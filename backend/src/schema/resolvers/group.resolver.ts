import { GraphQLError } from 'graphql';
import type { PostGroup } from '@prisma/client';
import type { GraphQLContext } from '../../context';
import { requireAuth } from '../../lib/requireAuth';
import { generateSlug } from '../../lib/slug';
import { livePostWhere } from '../../lib/postVisibility';

const NAME_MAX = 40;

const badInput = (message: string) =>
   new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });

const publicGroup = ({ id, key, name }: PostGroup, postCount = 0) => ({ id, key, name, postCount });

// List/detail post queries include `group`; posts from mutations only carry groupId.
type PostParent = { groupId?: string | null; group?: PostGroup | null };

export const groupResolvers = {
   Post: {
      group: async (parent: PostParent, _: unknown, ctx: GraphQLContext) => {
         if (parent.group !== undefined) return parent.group && publicGroup(parent.group);
         if (!parent.groupId) return null;
         const row = await ctx.prisma.postGroup.findUnique({ where: { id: parent.groupId } });
         return row && publicGroup(row);
      },
   },

   Query: {
      groups: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
         // WHY count live posts in the same query: /blog hides groups with
         // nothing published yet, so an empty group never shows as a filter.
         const rows = await ctx.prisma.postGroup.findMany({
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
            include: { _count: { select: { posts: { where: livePostWhere() } } } },
         });
         return rows.map((g) => publicGroup(g, g._count.posts));
      },
   },

   Mutation: {
      createGroup: async (_: unknown, { name: raw }: { name: string }, ctx: GraphQLContext) => {
         requireAuth(ctx);
         const name = raw.trim().replace(/\s+/g, ' ');
         if (!name) throw badInput('Give the group a name.');
         if (name.length > NAME_MAX) throw badInput(`Keep the name under ${NAME_MAX} characters.`);
         const key = generateSlug(name).slice(0, 60);
         if (await ctx.prisma.postGroup.findUnique({ where: { key } })) {
            throw badInput(`"${name}" already exists.`);
         }
         const last = await ctx.prisma.postGroup.aggregate({ _max: { sortOrder: true } });
         const created = await ctx.prisma.postGroup.create({
            data: { key, name, sortOrder: (last._max.sortOrder ?? 0) + 1 },
         });
         return publicGroup(created);
      },

      deleteGroup: async (_: unknown, { id }: { id: string }, ctx: GraphQLContext) => {
         requireAuth(ctx);
         // ON DELETE SET NULL ungroups its posts; nothing else is touched.
         const { count } = await ctx.prisma.postGroup.deleteMany({ where: { id } });
         if (count === 0) throw new GraphQLError('Group not found', { extensions: { code: 'NOT_FOUND' } });
         return true;
      },
   },
};
