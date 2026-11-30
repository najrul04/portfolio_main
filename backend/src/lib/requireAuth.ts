import { GraphQLError } from 'graphql';
import type { GraphQLContext } from '../context';

// Throws if the request has no authenticated admin. Used to guard admin resolvers.
// WHY shared: post and testimonial resolvers both need the exact same check.
export const requireAuth = (ctx: GraphQLContext) => {
   if (!ctx.user) {
      throw new GraphQLError('Not authenticated', {
         extensions: { code: 'UNAUTHENTICATED' },
      });
   }
};
