import { GraphQLError } from 'graphql';
import type { Post } from '@prisma/client';
import type { GraphQLContext } from '../../context';
import { requireAuth } from '../../lib/requireAuth';
import { normalizeTags } from '../../lib/tags';
import { isPostLive, isPostScheduled, livePostWhere } from '../../lib/postVisibility';
import { loadTopReactions } from './social.resolver';

interface PostInput {
   title: string;
   slug: string;
   content: string;
   excerpt: string;
   coverImage?: string | null;
   coverVideo?: string | null;
   sourceUrl?: string | null;
   platformId?: string | null;
   groupId?: string | null;
   tags: string[];
   published?: boolean | null;
   // ISO string. Only meaningful when the post ends up published.
   publishedAt?: string | null;
}

const badInput = (message: string) =>
   new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });

// Parses the optional publishedAt input. Empty or missing = not given.
const parsePublishedAt = (raw: string | null | undefined): Date | null => {
   if (raw === null || raw === undefined || raw.trim() === '') return null;
   const date = new Date(raw);
   if (Number.isNaN(date.getTime())) throw badInput('publishedAt is not a valid date');
   return date;
};

// Decides the stored publishedAt for create/update.
// - draft: null (a draft has no public date)
// - published + explicit time: that instant (future = scheduled, past = backdated)
// - published, no time: keep the existing publishedAt when it is already in
//   the past (editing a live post must not bump its date), else publish now
//   (this also turns a scheduled post into "publish now").
const resolvePublishedAt = (
   published: boolean,
   requested: Date | null,
   existing: Date | null,
   now: Date
): Date | null => {
   if (!published) return null;
   if (requested) return requested;
   if (existing && existing <= now) return existing;
   return now;
};

// Prisma's DateTime fields serialize as Date objects. GraphQL's String scalar
// can't accept Date directly — we ISO-stringify on the way out.
// Why centralize: every Post returned needs this; missing one would crash the resolver.
// Generic so extra loaded data (the `_count` include) passes through to the
// field resolvers in social.resolver.ts.
export const serializePost = <T extends Post>(post: T) => ({
   ...post,
   publishedAt: post.publishedAt ? post.publishedAt.toISOString() : null,
   createdAt: post.createdAt.toISOString(),
   updatedAt: post.updatedAt.toISOString(),
});

// Comment + reaction totals loaded in the same query as the posts.
// WHY: the list cards show both counts; a per-row count query would be N+1.
// The platform row rides along too, so cards get their logo without a query each.
const withCounts = {
   _count: { select: { reactions: true, comments: true } },
   platform: true,
   group: true,
} as const;

// Pulls the first markdown image URL out of a post body.
// Why regex (not a markdown parser): we only need the first `![alt](url)` token
// and the cost of importing remark just for this would be silly. The pattern
// stays conservative — won't match HTML <img> or nested parens in URLs.
const extractFirstImageUrl = (markdown: string | null | undefined): string | null => {
   if (!markdown) return null;
   // Embedded PDFs (#pdf) and videos (#video) aren't images themselves, but
   // they carry one in the markdown title slot: ![Title](url#pdf "thumb-url").
   // Use that thumbnail (PDF first page / video poster); skip them without one.
   for (const match of markdown.matchAll(/!\[[^\]]*\]\(([^)\s]+)(?:\s+"([^"]*)")?[^)]*\)/g)) {
      const [, url, title] = match;
      if (url.endsWith('#pdf') || url.endsWith('#video')) {
         if (title) return title;
         continue;
      }
      return url;
   }
   return null;
};

export const postResolvers = {
   // Field-level resolver — runs lazily, only when a query selects `thumbnailUrl`.
   // Parent here is the Post row Prisma returned (includes content), so no extra DB hit.
   Post: {
      thumbnailUrl: (parent: Post): string | null =>
         parent.coverImage ?? extractFirstImageUrl(parent.content),
      // Parent is already serialized (publishedAt is an ISO string here).
      scheduled: (parent: { published: boolean; publishedAt: string | null }): boolean =>
         isPostScheduled(parent),
   },

   Query: {
      posts: async (
         _: unknown,
         args: {
            page?: number | null;
            perPage?: number | null;
            tag?: string | null;
            search?: string | null;
            platform?: string | null; // platform key
            group?: string | null; // group key
         },
         ctx: GraphQLContext
      ) => {
         // Clamp inputs — never trust client values for skip/take.
         // perPage upper bound (50) prevents a malicious caller from asking
         // for a million rows in one shot.
         const page = Math.max(1, args.page ?? 1);
         const perPage = Math.min(50, Math.max(1, args.perPage ?? 10));
         const skip = (page - 1) * perPage;

         // Filters run in Postgres (not in JS) so pagination + total stay
         // correct: page 2 of a tag filter is page 2 of MATCHING posts.
         const tag = args.tag?.trim();
         const search = args.search?.trim();
         const where = {
            ...livePostWhere(),
            ...(tag ? { tags: { has: tag } } : {}),
            ...(args.platform ? { platform: { key: args.platform } } : {}),
            ...(args.group ? { group: { key: args.group } } : {}),
            ...(search
               ? {
                    OR: [
                       { title: { contains: search, mode: 'insensitive' as const } },
                       { excerpt: { contains: search, mode: 'insensitive' as const } },
                    ],
                 }
               : {}),
         };

         // Parallel: row fetch + count. Saves one round-trip's worth of latency.
         const [posts, total] = await Promise.all([
            ctx.prisma.post.findMany({
               where,
               // createdAt breaks ties so paging stays stable when two posts
               // share a publishedAt (e.g. a batch import).
               orderBy: [{ publishedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
               include: withCounts,
               skip,
               take: perPage,
            }),
            ctx.prisma.post.count({ where }),
         ]);

         const totalPages = Math.max(1, Math.ceil(total / perPage));
         const top = await loadTopReactions(
            ctx.prisma,
            posts.map((p) => p.id)
         );
         return {
            items: posts.map((p) => ({ ...serializePost(p), _topReactions: top.get(p.id) ?? [] })),
            total,
            page,
            perPage,
            totalPages,
            hasNext: page < totalPages,
            hasPrev: page > 1,
         };
      },

      tags: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
         // Distinct tags across live posts only — the public filter must
         // not leak tags that exist solely on drafts or scheduled posts. Post count is small
         // (personal blog), so flatten-in-JS beats a raw SQL unnest for clarity.
         const rows = await ctx.prisma.post.findMany({
            where: livePostWhere(),
            select: { tags: true },
         });
         return [...new Set(rows.flatMap((r) => r.tags))].sort((a, b) =>
            a.localeCompare(b)
         );
      },

      post: async (_: unknown, { slug }: { slug: string }, ctx: GraphQLContext) => {
         const post = await ctx.prisma.post.findUnique({ where: { slug }, include: withCounts });
         // Public endpoint — drafts and scheduled posts return null, same as
         // missing posts (don't leak existence before the publish time).
         if (!post || !isPostLive(post)) return null;
         return serializePost(post);
      },

      allPosts: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
         requireAuth(ctx);
         const posts = await ctx.prisma.post.findMany({
            orderBy: { createdAt: 'desc' },
            include: withCounts,
         });
         return posts.map(serializePost);
      },

      postById: async (_: unknown, { id }: { id: string }, ctx: GraphQLContext) => {
         requireAuth(ctx);
         const post = await ctx.prisma.post.findUnique({ where: { id }, include: withCounts });
         return post ? serializePost(post) : null;
      },
   },

   Mutation: {
      createPost: async (_: unknown, { input }: { input: PostInput }, ctx: GraphQLContext) => {
         requireAuth(ctx);
         // number = max+1: creation-order numbering that never renumbers on
         // delete. Read-then-write race is fine for a single-admin blog.
         const published = input.published ?? false;
         const publishedAt = resolvePublishedAt(
            published,
            parsePublishedAt(input.publishedAt),
            null,
            new Date()
         );
         const maxAgg = await ctx.prisma.post.aggregate({ _max: { number: true } });
         const created = await ctx.prisma.post.create({
            data: {
               number: (maxAgg._max.number ?? 0) + 1,
               title: input.title,
               slug: input.slug,
               content: input.content,
               excerpt: input.excerpt,
               coverImage: input.coverImage ?? null,
               coverVideo: input.coverVideo?.trim() || null,
               sourceUrl: input.sourceUrl?.trim() || null,
               platformId: input.platformId || null,
               groupId: input.groupId || null,
               tags: normalizeTags(input.tags),
               published,
               publishedAt,
            },
         });
         return serializePost(created);
      },

      updatePost: async (
         _: unknown,
         { id, input }: { id: string; input: PostInput },
         ctx: GraphQLContext
      ) => {
         requireAuth(ctx);
         // Parse before any DB work so bad input fails fast.
         const requested = parsePublishedAt(input.publishedAt);
         // Read first: publishedAt depends on the stored state.
         const existing = await ctx.prisma.post.findUnique({
            where: { id },
            select: { published: true, publishedAt: true },
         });
         if (!existing) {
            throw new GraphQLError('Post not found', { extensions: { code: 'NOT_FOUND' } });
         }
         // Omitting `published` leaves it untouched, so decide with the stored value.
         const published = input.published ?? existing.published;
         const updated = await ctx.prisma.post.update({
            where: { id },
            data: {
               title: input.title,
               slug: input.slug,
               content: input.content,
               excerpt: input.excerpt,
               coverImage: input.coverImage ?? null,
               coverVideo: input.coverVideo?.trim() || null,
               sourceUrl: input.sourceUrl?.trim() || null,
               platformId: input.platformId || null,
               groupId: input.groupId || null,
               tags: normalizeTags(input.tags),
               // `?? undefined` so omitting `published` leaves it untouched
               // (passing null would clear it, which we don't want).
               published: input.published ?? undefined,
               publishedAt: resolvePublishedAt(
                  published,
                  requested,
                  existing.publishedAt,
                  new Date()
               ),
            },
         });
         return serializePost(updated);
      },

      deletePost: async (_: unknown, { id }: { id: string }, ctx: GraphQLContext) => {
         requireAuth(ctx);
         await ctx.prisma.post.delete({ where: { id } });
         return true;
      },

      togglePublish: async (_: unknown, { id }: { id: string }, ctx: GraphQLContext) => {
         requireAuth(ctx);
         // Read-then-write so we can flip whatever the current value is.
         // Race condition is acceptable here: only one admin, rare concurrent edits.
         const existing = await ctx.prisma.post.findUnique({ where: { id } });
         if (!existing) {
            throw new GraphQLError('Post not found', { extensions: { code: 'NOT_FOUND' } });
         }
         const now = new Date();
         // WHY a scheduled post publishes (not unpublishes): from the admin's
         // view it is not live yet, so the eye toggle means "make it live now".
         const publish = !existing.published || isPostScheduled(existing, now);
         const updated = await ctx.prisma.post.update({
            where: { id },
            data: publish
               ? {
                    published: true,
                    // Keep a past publishedAt (re-publishing keeps the original
                    // date); null or future becomes now.
                    publishedAt:
                       existing.publishedAt && existing.publishedAt <= now
                          ? existing.publishedAt
                          : now,
                 }
               : { published: false, publishedAt: null },
         });
         return serializePost(updated);
      },
   },
};
