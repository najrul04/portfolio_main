import { authResolvers } from './auth.resolver';
import { postResolvers } from './post.resolver';
import { testimonialResolvers } from './testimonial.resolver';

// Manual merge keeps things explicit — no merge library needed for a few resolvers.
// If this grows past 3-4 modules, swap to @graphql-tools/merge.
export const resolvers = {
   Query: {
      ...postResolvers.Query,
      ...testimonialResolvers.Query,
   },
   Mutation: {
      ...authResolvers.Mutation,
      ...postResolvers.Mutation,
      ...testimonialResolvers.Mutation,
   },
   // Type-level resolvers (computed fields on Post)
   Post: postResolvers.Post,
};
