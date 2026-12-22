import { gql } from '@apollo/client';

// All queries live here — never inlined in components.
// Why: a) easy to grep when the schema changes, b) prevents drift where two
// components query the same data with different field selections.

// Public — published posts, paginated. The envelope (items + totalPages etc)
// lets the list render page numbers without a second round-trip.
// thumbnailUrl is server-computed: explicit coverImage if set, else first
// image from the post content.
export const POSTS = gql`
   query Posts($page: Int, $perPage: Int, $tag: String, $search: String, $platform: String, $group: String) {
      posts(page: $page, perPage: $perPage, tag: $tag, search: $search, platform: $platform, group: $group) {
         items {
            id
            number
            title
            slug
            excerpt
            thumbnailUrl
            sourceUrl
            platform {
               id
               key
               name
               logoUrl
            }
            group {
               id
               key
               name
            }
            # Fetched so the card can render a content preview when the post
            # has no thumbnail. Trade-off: list responses get bigger. Acceptable
            # for a personal blog (handful of posts); if the corpus grows, add
            # a backend preview field that returns first N chars stripped.
            content
            tags
            # Public date: publishedAt (fallback createdAt for safety).
            publishedAt
            createdAt
            # Counts only: both come from the posts query itself (no N+1).
            # Never add reactionCounts / myReaction here, they cost one query
            # per post.
            reactionCount
            commentCount
            # Up to 3 types for the card's stacked emojis. Batched server-side
            # in one query for the whole page, so still no N+1.
            topReactions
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
         coverVideo
         sourceUrl
         platform {
            id
            key
            name
            logoUrl
         }
         group {
            id
            key
            name
         }
         tags
         publishedAt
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
         # Cover, or the first image in the body: shown as the row thumbnail.
         thumbnailUrl
         tags
         # "Shared on" column: which site the post is also on, and the link there.
         sourceUrl
         platform {
            id
            key
            name
            logoUrl
         }
         group {
            id
            key
            name
         }
         published
         # scheduled = published with a future publishedAt (server-computed so
         # the badge doesn't depend on the admin's clock).
         publishedAt
         scheduled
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
         coverVideo
         sourceUrl
         platform {
            id
            key
            name
            logoUrl
         }
         group {
            id
            key
            name
         }
         tags
         published
         publishedAt
         scheduled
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

// Public — reaction counts of one post plus this visitor's own reaction.
// WHY a separate query (not fields on POST_BY_SLUG): the visitor id only
// exists in the browser's localStorage, so it is fetched after mount.
export const POST_REACTIONS = gql`
   query PostReactions($postId: ID!, $visitorId: String) {
      postReactions(postId: $postId, visitorId: $visitorId) {
         postId
         counts {
            type
            count
         }
         total
         myReaction
      }
   }
`;

// Public — comments of a published post, oldest first. No email field.
export const COMMENTS = gql`
   query Comments($postId: ID!) {
      comments(postId: $postId) {
         id
         postId
         name
         body
         isAuthor
         parentId
         createdAt
      }
   }
`;

// Admin — newest comments across all posts, with the private email and the
// post they belong to. Requires auth header.
export const ADMIN_COMMENTS = gql`
   query AdminComments($limit: Int) {
      adminComments(limit: $limit) {
         id
         postId
         name
         email
         body
         isAuthor
         parentId
         parentName
         createdAt
         postTitle
         postSlug
         postPublished
      }
   }
`;

// Admin notification bell: newest visitor comments and reactions.
export const ADMIN_ACTIVITY = gql`
   query AdminActivity($limit: Int) {
      adminActivity(limit: $limit) {
         id
         kind
         at
         postTitle
         postSlug
         name
         body
         reaction
      }
   }
`;

// Public: platforms for the /blog filter buttons and the admin picker.
export const PLATFORMS = gql`
   query Platforms {
      platforms {
         id
         key
         name
         logoUrl
      }
   }
`;

// Groups (topic series) for the /blog filter and the editor picker.
export const GROUPS = gql`
   query Groups {
      groups {
         id
         key
         name
         postCount
      }
   }
`;

// Public: total number of live posts, for the count next to the /blog title.
// perPage 1 keeps it tiny; only `total` is selected.
export const POST_TOTAL = gql`
   query PostTotal {
      posts(page: 1, perPage: 1) {
         total
      }
   }
`;
