import { GraphQLError } from 'graphql';
import type { Platform } from '@prisma/client';
import type { GraphQLContext } from '../../context';
import { requireAuth } from '../../lib/requireAuth';
import { generateSlug } from '../../lib/slug';
import { serializePost } from './post.resolver';

const NAME_MAX = 40;
const URL_MAX = 500;

const badInput = (message: string) =>
   new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });

const publicPlatform = ({ id, key, name, logoUrl }: Platform) => ({ id, key, name, logoUrl });

// Post rows from list/detail queries already carry `platform` (included with
// the counts); posts returned by mutations only have platformId, so load it.
type PostParent = { platformId?: string | null; platform?: Platform | null };

export const platformResolvers = {
   Post: {
      platform: async (parent: PostParent, _: unknown, ctx: GraphQLContext) => {
         if (parent.platform !== undefined) return parent.platform && publicPlatform(parent.platform);
         if (!parent.platformId) return null;
         const row = await ctx.prisma.platform.findUnique({ where: { id: parent.platformId } });
         return row && publicPlatform(row);
      },
   },

   Query: {
      platforms: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
         const rows = await ctx.prisma.platform.findMany({
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
         });
         return rows.map(publicPlatform);
      },
   },

   Mutation: {
      createPlatform: async (
         _: unknown,
         { input }: { input: { name: string; logoUrl?: string | null } },
         ctx: GraphQLContext
      ) => {
         requireAuth(ctx);
         const name = input.name.trim().replace(/\s+/g, ' ');
         if (!name) throw badInput('Give the platform a name.');
         if (name.length > NAME_MAX) throw badInput(`Keep the name under ${NAME_MAX} characters.`);

         const logoUrl = input.logoUrl?.trim() || null;
         if (logoUrl && (!/^https?:\/\//i.test(logoUrl) || logoUrl.length > URL_MAX)) {
            throw badInput('The logo must be an uploaded image or an http(s) link.');
         }

         const key = generateSlug(name).slice(0, 60);
         if (await ctx.prisma.platform.findUnique({ where: { key } })) {
            throw badInput(`"${name}" is already in the list.`);
         }
         // New platforms go to the end of the list.
         const last = await ctx.prisma.platform.aggregate({ _max: { sortOrder: true } });
         const created = await ctx.prisma.platform.create({
            data: { key, name, logoUrl, sortOrder: (last._max.sortOrder ?? 0) + 1 },
         });
         return publicPlatform(created);
      },

      setPostPlatform: async (
         _: unknown,
         args: { id: string; platformId?: string | null; sourceUrl?: string | null },
         ctx: GraphQLContext
      ) => {
         requireAuth(ctx);
         const sourceUrl = args.sourceUrl?.trim() || null;
         if (sourceUrl && (!/^https?:\/\//i.test(sourceUrl) || sourceUrl.length > URL_MAX)) {
            throw badInput('The link must start with http:// or https://');
         }
         const platformId = args.platformId || null;
         if (platformId && !(await ctx.prisma.platform.findUnique({ where: { id: platformId } }))) {
            throw badInput('That platform no longer exists.');
         }
         const exists = await ctx.prisma.post.findUnique({ where: { id: args.id }, select: { id: true } });
         if (!exists) throw new GraphQLError('Post not found', { extensions: { code: 'NOT_FOUND' } });
         const updated = await ctx.prisma.post.update({
            where: { id: args.id },
            data: { platformId, sourceUrl },
            include: { platform: true },
         });
         return serializePost(updated);
      },

      deletePlatform: async (_: unknown, { id }: { id: string }, ctx: GraphQLContext) => {
         requireAuth(ctx);
         // Posts keep their content; the FK's ON DELETE SET NULL unlinks them.
         const { count } = await ctx.prisma.platform.deleteMany({ where: { id } });
         if (count === 0) {
            throw new GraphQLError('Platform not found', { extensions: { code: 'NOT_FOUND' } });
         }
         return true;
      },
   },
};
