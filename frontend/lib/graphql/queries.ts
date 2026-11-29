import { gql } from '@apollo/client';

// All queries live here — never inlined in components.
// Why: a) easy to grep when the schema changes, b) prevents drift where two
// components query the same data with different field selections.

// Public — published posts, paginated. The envelope (items + totalPages etc)
// lets the list render page numbers without a second round-trip.
// thumbnailUrl is server-computed: explicit coverImage if set, else first
// image from the post content.
export const POSTS = gql`
   query Posts($page: Int, $perPage: Int, $tag: String, $search: String) {
      posts(page: $page, perPage: $perPage, tag: $tag, search: $search) {
         items {
            id
            number
            title
            slug
            excerpt
            thumbnailUrl
            sourceUrl
            # Fetched so the card can render a content preview when the post
            # has no thumbnail. Trade-off: list responses get bigger. Acceptable
            # for a personal blog (handful of posts); if the corpus grows, add
            # a backend preview field that returns first N chars stripped.
            content
            tags
            createdAt
         }
         total
         page
         perPage
         totalPages
         hasNext
         hasPrev
      }
   }
`;

// Public — distinct tags across published posts. Populates the blog filter
// dropdown without shipping every post to the client.
export const TAGS = gql`
   query Tags {
      tags
   }
`;

// Public — full content for a single post (used when reading inline).
export const POST_BY_SLUG = gql`
   query Post($slug: String!) {
      post(slug: $slug) {
         id
         title
         slug
         content
         excerpt
         coverImage
         sourceUrl
         tags
         createdAt
         updatedAt
      }
   }
`;

// Admin — every post, including drafts. Requires auth header.
export const ALL_POSTS = gql`
   query AllPosts {
      allPosts {
         id
         number
         title
         slug
         excerpt
         tags
         published
         createdAt
         updatedAt
      }
   }
`;

// Admin — full post by id, used to pre-fill the edit form.
export const POST_BY_ID = gql`
   query PostById($id: ID!) {
      postById(id: $id) {
         id
         title
         slug
         content
         excerpt
         coverImage
         sourceUrl
         tags
         published
         createdAt
         updatedAt
      }
   }
`;

// Public — approved visitor testimonials, merged into the home Testimonials
// rail after the static ones. The public type has no email field by design.
export const APPROVED_TESTIMONIALS = gql`
   query ApprovedTestimonials {
      approvedTestimonials {
         id
         name
         designation
         country
         review
         linkedinUrl
         photoUrl
         date
      }
   }
`;

// Admin — every submitted testimonial (optionally by status), including the
// private email. Requires auth header.
export const TESTIMONIALS = gql`
   query Testimonials($status: TestimonialStatus) {
      testimonials(status: $status) {
         id
         name
         designation
         country
         email
         review
         linkedinUrl
         photoUrl
         status
         approvedAt
         createdAt
         updatedAt
      }
   }
`;
