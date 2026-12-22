import { randomUUID } from 'crypto';
import { GraphQLError } from 'graphql';
import type { Post, PrismaClient, ReactionType } from '@prisma/client';
import type { GraphQLContext } from '../../context';
import { requireAuth } from '../../lib/requireAuth';
import { isPostLive } from '../../lib/postVisibility';
import {
   commentAttemptLimiter,
   commentSubmitLimiter,
   newReactionLimiter,
   reactionLimiter,
} from '../../lib/rateLimit';

// Reactions and comments on blog posts.

// Fixed display order, LinkedIn style. Also used to validate input.
const REACTION_TYPES: readonly ReactionType[] = [
   'LIKE',
   'LOVE',
   'HAHA',
   'INSIGHTFUL',
   'CELEBRATE',
   'WOW',
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const LIMITS = { name: 80, email: 200, body: 2000 } as const;
// Display name for comments left without one.
const GUEST_NAME = 'Guest';
// Same fallback for the blog author, who should never show up as "Guest".
const AUTHOR_NAME = 'Najrul Islam';
const MIN_BODY_CHARS = 2;
// WHY 2: real comments rarely need more links; link spam almost always does.
const MAX_LINKS = 2;
const ADMIN_COMMENTS_DEFAULT = 50;
const ADMIN_COMMENTS_MAX = 200;
const ACTIVITY_DEFAULT = 30;
const ACTIVITY_MAX = 50;

const badInput = (message: string) =>
   new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });
const tooMany = (message: string) =>
   new GraphQLError(message, { extensions: { code: 'TOO_MANY_REQUESTS' } });
const notFound = (message: string) =>
   new GraphQLError(message, { extensions: { code: 'NOT_FOUND' } });

interface ReactionCount {
   type: ReactionType;
   count: number;
}

interface ReactionSummary {
   postId: string;
   counts: ReactionCount[];
   total: number;
   myReaction: ReactionType | null;
}

interface CommentInput {
   postId: string;
   name?: string | null;
   body: string;
   email?: string | null;
   website?: string | null; // honeypot: hidden in the form, humans leave it empty
   parentId?: string | null; // admin only: the comment being answered
}

// Shape of a Post row as returned by post.resolver.ts, with the optional
// `_count` include used by list/detail queries.
type PostParent = Post & {
   _count?: { reactions: number; comments: number };
   // Preloaded by the posts list query (see loadTopReactions).
   _topReactions?: ReactionType[];
};

// How many reaction types a card shows.
const TOP_REACTIONS = 3;

// Most-used types first; ties keep the fixed display order (Like, Love, ...).
const topFromGroups = (groups: { type: ReactionType; _count: { _all: number } }[]): ReactionType[] =>
   countsFromGroups(groups)
      .counts.filter((c) => c.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, TOP_REACTIONS)
      .map((c) => c.type);

// Top reaction types for many posts in ONE groupBy.
// WHY: list cards show them, and a per-post query would be N+1.
export const loadTopReactions = async (
   prisma: PrismaClient,
   postIds: string[]
): Promise<Map<string, ReactionType[]>> => {
   const result = new Map<string, ReactionType[]>();
   if (postIds.length === 0) return result;
   const rows = await prisma.postReaction.groupBy({
      by: ['postId', 'type'],
      where: { postId: { in: postIds } },
      _count: { _all: true },
   });
   const byPost = new Map<string, { type: ReactionType; _count: { _all: number } }[]>();
   for (const row of rows) {
      const list = byPost.get(row.postId) ?? [];
      list.push({ type: row.type, _count: row._count });
      byPost.set(row.postId, list);
   }
   for (const id of postIds) result.set(id, topFromGroups(byPost.get(id) ?? []));
   return result;
};

// Public comment fields. WHY an explicit select: email must never leave the
// DB on a public path, even by accident through a future schema change.
const publicCommentSelect = {
   id: true,
   postId: true,
   name: true,
   body: true,
   isAuthor: true,
   parentId: true,
   createdAt: true,
} as const;

const isValidVisitorId = (id: unknown): id is string =>
   typeof id === 'string' && UUID_RE.test(id);

// Posts visitors may interact with: live ones, i.e. published and past their
// publishedAt (admin: any, including drafts and scheduled posts).
const findVisiblePost = async (ctx: GraphQLContext, postId: string) => {
   if (typeof postId !== 'string' || !postId) return null;
   const post = await ctx.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true, published: true, publishedAt: true },
   });
   if (!post || (!isPostLive(post) && !ctx.user)) return null;
   return post;
};

const countsFromGroups = (groups: { type: ReactionType; _count: { _all: number } }[]) => {
   const byType = new Map(groups.map((g) => [g.type, g._count._all]));
   const counts = REACTION_TYPES.map((type) => ({ type, count: byType.get(type) ?? 0 }));
   return { counts, total: counts.reduce((sum, c) => sum + c.count, 0) };
};

const reactionSummary = async (
   prisma: PrismaClient,
   postId: string,
   visitorId: string | null
): Promise<ReactionSummary> => {
   const [groups, mine] = await Promise.all([
      prisma.postReaction.groupBy({
         by: ['type'],
         where: { postId },
         _count: { _all: true },
      }),
      visitorId
         ? prisma.postReaction.findUnique({
              where: { postId_visitorId: { postId, visitorId } },
              select: { type: true },
           })
         : Promise.resolve(null),
   ]);
   return { postId, ...countsFromGroups(groups), myReaction: mine?.type ?? null };
};

// Single line, collapsed whitespace, control characters removed.
const cleanLine = (value: unknown): string =>
   typeof value === 'string'
      ? value
           .replace(/[\u0000-\u001f\u007f]/g, ' ')
           .replace(/\s+/g, ' ')
           .trim()
      : '';

// Multi-line plain text: keeps \n, drops other control characters, and caps
// runs of blank lines so one comment cannot push the page down forever.
const cleanBody = (value: unknown): string =>
   typeof value === 'string'
      ? value
           .replace(/\r\n?/g, '\n')
           .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
           .replace(/[^\S\n]+/g, ' ')
           .split('\n')
           .map((l) => l.trim())
           .join('\n')
           .replace(/\n{3,}/g, '\n\n')
           .trim()
      : '';

const countLinks = (text: string): number =>
   // WHY one pattern for both forms: "https://www.x.com" must count once.
   (text.match(/\b(?:https?:\/\/|www\.)\S+/gi) ?? []).length;

const serializeComment = <T extends { createdAt: Date }>(c: T) => ({
   ...c,
   createdAt: c.createdAt.toISOString(),
});

export const socialResolvers = {
   Post: {
      // WHY prefer `_count`: list/detail queries load it with the posts in one
      // query (no N+1). Fallback covers posts returned by admin mutations.
      reactionCount: (parent: PostParent, _: unknown, ctx: GraphQLContext) =>
         parent._count?.reactions ??
         ctx.prisma.postReaction.count({ where: { postId: parent.id } }),

      commentCount: (parent: PostParent, _: unknown, ctx: GraphQLContext) =>
         parent._count?.comments ?? ctx.prisma.comment.count({ where: { postId: parent.id } }),

      // One groupBy per post. Meant for the single post page; list queries
      // should select only reactionCount.
      reactionCounts: async (parent: PostParent, _: unknown, ctx: GraphQLContext) => {
         const groups = await ctx.prisma.postReaction.groupBy({
            by: ['type'],
            where: { postId: parent.id },
            _count: { _all: true },
         });
         return countsFromGroups(groups).counts;
      },

      // Preloaded on lists; single-post queries fall back to one groupBy.
      topReactions: async (parent: PostParent, _: unknown, ctx: GraphQLContext) => {
         if (parent._topReactions) return parent._topReactions;
         const groups = await ctx.prisma.postReaction.groupBy({
            by: ['type'],
            where: { postId: parent.id },
            _count: { _all: true },
         });
         return topFromGroups(groups);
      },

      myReaction: async (
         parent: PostParent,
         { visitorId }: { visitorId?: string | null },
         ctx: GraphQLContext
      ): Promise<ReactionType | null> => {
         if (!isValidVisitorId(visitorId)) return null;
         const mine = await ctx.prisma.postReaction.findUnique({
            where: { postId_visitorId: { postId: parent.id, visitorId } },
            select: { type: true },
         });
         return mine?.type ?? null;
      },
   },

   Query: {
      postReactions: async (
         _: unknown,
         { postId, visitorId }: { postId: string; visitorId?: string | null },
         ctx: GraphQLContext
      ) => {
         const post = await findVisiblePost(ctx, postId);
         if (!post) throw notFound('Post not found');
         return reactionSummary(ctx.prisma, post.id, isValidVisitorId(visitorId) ? visitorId : null);
      },

      comments: async (_: unknown, { postId }: { postId: string }, ctx: GraphQLContext) => {
         const post = await findVisiblePost(ctx, postId);
         // Drafts and missing posts look the same (empty), like `post(slug)`.
         if (!post) return [];
         const rows = await ctx.prisma.comment.findMany({
            where: { postId: post.id },
            orderBy: { createdAt: 'asc' },
            select: publicCommentSelect,
            // WHY a cap: protects the page if a post ever gets flooded.
            take: 500,
         });
         return rows.map(serializeComment);
      },

      adminComments: async (
         _: unknown,
         { limit }: { limit?: number | null },
         ctx: GraphQLContext
      ) => {
         requireAuth(ctx);
         const take = Math.min(ADMIN_COMMENTS_MAX, Math.max(1, limit ?? ADMIN_COMMENTS_DEFAULT));
         const rows = await ctx.prisma.comment.findMany({
            orderBy: { createdAt: 'desc' },
            take,
            include: {
               post: { select: { title: true, slug: true, published: true } },
               parent: { select: { name: true } },
            },
         });
         return rows.map(({ post, parent, ...c }) => ({
            ...serializeComment(c),
            parentName: parent?.name ?? null,
            postTitle: post.title,
            postSlug: post.slug,
            postPublished: post.published,
         }));
      },

      // Notification feed for the admin bell. WHY built from the existing
      // comment and reaction rows (no notifications table): nothing to keep in
      // sync, and deleting a comment removes its notification for free. Read
      // state is kept in the admin's browser (single admin).
      adminActivity: async (
         _: unknown,
         { limit }: { limit?: number | null },
         ctx: GraphQLContext
      ) => {
         requireAuth(ctx);
         const take = Math.min(ACTIVITY_MAX, Math.max(1, limit ?? ACTIVITY_DEFAULT));
         const post = { select: { title: true, slug: true } };
         const [comments, reactions] = await Promise.all([
            ctx.prisma.comment.findMany({
               // Own replies are not news.
               where: { isAuthor: false },
               orderBy: { createdAt: 'desc' },
               take,
               include: { post },
            }),
            ctx.prisma.postReaction.findMany({
               orderBy: { updatedAt: 'desc' },
               take,
               include: { post },
            }),
         ]);
         const items = [
            ...comments.map((c) => ({
               id: `comment:${c.id}`,
               kind: 'COMMENT' as const,
               at: c.createdAt,
               postTitle: c.post.title,
               postSlug: c.post.slug,
               name: c.name,
               body: c.body,
               reaction: null,
            })),
            ...reactions.map((r) => ({
               id: `reaction:${r.id}`,
               kind: 'REACTION' as const,
               at: r.updatedAt,
               postTitle: r.post.title,
               postSlug: r.post.slug,
               name: null,
               body: null,
               reaction: r.type,
            })),
         ];
         return items
            .sort((a, b) => b.at.getTime() - a.at.getTime())
            .slice(0, take)
            .map((i) => ({ ...i, at: i.at.toISOString() }));
      },
   },

   Mutation: {
      // Sets the visitor's reaction to `type`, or removes it when `type` is null.
      // WHY a target state (not a toggle): toggles read-then-write, so two
      // racing clicks could both read "none" and leave the reaction set after
      // the visitor removed it. A target state is idempotent per request.
      react: async (
         _: unknown,
         args: { postId: string; visitorId: string; type?: ReactionType | null },
         ctx: GraphQLContext
      ): Promise<ReactionSummary> => {
         if (!reactionLimiter.hit(ctx.ip)) {
            throw tooMany('Too many reactions. Please try again later.');
         }
         if (!isValidVisitorId(args.visitorId)) throw badInput('Invalid visitor id');
         const target = args.type ?? null;
         if (target !== null && !REACTION_TYPES.includes(target)) throw badInput('Invalid reaction');
         const post = await findVisiblePost(ctx, args.postId);
         if (!post) throw notFound('Post not found');

         const key = { postId: post.id, visitorId: args.visitorId };
         if (target === null) {
            // deleteMany (not delete): removing an absent reaction must not throw.
            await ctx.prisma.postReaction.deleteMany({ where: key });
         } else {
            const existing = await ctx.prisma.postReaction.findUnique({
               where: { postId_visitorId: key },
               select: { type: true },
            });
            if (!existing && !newReactionLimiter.hit(`${ctx.ip}:${post.id}`)) {
               throw tooMany('Too many reactions. Please try again later.');
            }
            if (existing?.type !== target) {
               // upsert keeps the DB unique key as the single source of truth
               // even when two requests from the same visitor race.
               await ctx.prisma.postReaction.upsert({
                  where: { postId_visitorId: key },
                  create: { ...key, type: target },
                  update: { type: target },
               });
            }
         }
         return reactionSummary(ctx.prisma, post.id, args.visitorId);
      },

      addComment: async (_: unknown, { input }: { input: CommentInput }, ctx: GraphQLContext) => {
         const isAdmin = Boolean(ctx.user);
         // WHY a fallback instead of "required": visitors skip the name field,
         // and a required name only made them leave without commenting.
         const name = cleanLine(input.name) || (isAdmin ? AUTHOR_NAME : GUEST_NAME);
         const body = cleanBody(input.body);

         // Honeypot filled: pretend success with an unsaved comment.
         // WHY not an error: a bot gets no signal to adapt to.
         if (input.website && input.website.trim()) {
            return {
               id: randomUUID(),
               postId: input.postId,
               name,
               body,
               isAuthor: false,
               parentId: null,
               createdAt: new Date().toISOString(),
            };
         }

         // Replies are the author's. This also catches an expired admin session,
         // which would otherwise post the reply publicly as a visitor.
         if (input.parentId) requireAuth(ctx);

         if (!isAdmin && !commentAttemptLimiter.hit(ctx.ip)) {
            throw tooMany('Too many attempts. Please try again later.');
         }

         if (name.length > LIMITS.name) {
            throw badInput(`Name must be ${LIMITS.name} characters or fewer`);
         }
         if (body.length < MIN_BODY_CHARS) throw badInput('Comment is required');
         if (body.length > LIMITS.body) {
            throw badInput(`Comment must be ${LIMITS.body} characters or fewer`);
         }
         if (countLinks(body) > MAX_LINKS) {
            throw badInput(`Comments can include at most ${MAX_LINKS} links`);
         }

         const emailRaw = cleanLine(input.email).toLowerCase();
         if (emailRaw && (emailRaw.length > LIMITS.email || !EMAIL_RE.test(emailRaw))) {
            throw badInput('Email is not valid');
         }

         const post = await findVisiblePost(ctx, input.postId);
         if (!post) throw notFound('Post not found');

         let parentId: string | null = null;
         if (input.parentId) {
            const parent = await ctx.prisma.comment.findFirst({
               where: { id: input.parentId, postId: post.id },
               select: { id: true, parentId: true },
            });
            if (!parent) throw notFound('That comment no longer exists');
            // Replying to a reply joins the same thread: one level of nesting
            // stays readable on phones.
            parentId = parent.parentId ?? parent.id;
         }

         // Counted only now, so failed validation never uses a real visitor's quota.
         if (!isAdmin && !commentSubmitLimiter.hit(ctx.ip)) {
            throw tooMany('Too many comments. Please try again later.');
         }

         const created = await ctx.prisma.comment.create({
            data: {
               postId: post.id,
               name,
               email: emailRaw || null,
               body,
               // Valid admin JWT on the request = the blog author.
               isAuthor: isAdmin,
               parentId,
            },
            select: publicCommentSelect,
         });
         return serializeComment(created);
      },

      deleteComment: async (_: unknown, { id }: { id: string }, ctx: GraphQLContext) => {
         requireAuth(ctx);
         const { count } = await ctx.prisma.comment.deleteMany({ where: { id } });
         if (count === 0) throw notFound('Comment not found');
         return true;
      },
   },
};
