// GraphQL schema. Single source of truth for the API contract.
// Why one big string instead of .graphql files: keeps the build simple
// (no loader, no codegen step) and lets editor TS hover work via the `gql` tag.

export const typeDefs = `#graphql
  type Post {
    id: ID!
    # Sequential number in creation order (#1 = first post ever written).
    # Stable: stored in the DB, never renumbered when posts are deleted.
    number: Int!
    title: String!
    slug: String!
    content: String!
    excerpt: String!
    coverImage: String
    # Optional video shown at the top of the post. coverImage is its thumbnail.
    coverVideo: String
    # Optional link to the post on another site (LinkedIn, Substack, ...).
    sourceUrl: String
    # Where the post was also published (card logo + /blog filter).
    platform: Platform
    # Topic group / series (/blog group filter, card label).
    group: PostGroup
    # Computed field: prefers the explicit coverImage, else the first image found
    # inside the markdown content. Lets the list view show a thumbnail without
    # the author having to set a cover separately.
    thumbnailUrl: String
    tags: [String!]!
    published: Boolean!
    # ISO timestamp when the post goes (or went) live. Null for drafts.
    # Public pages show this as the post date (fall back to createdAt).
    publishedAt: String
    # True when published but publishedAt is still in the future. Visitors do
    # not see the post until then.
    scheduled: Boolean!
    createdAt: String!
    updatedAt: String!
    # Total reactions (all types). Loaded with the post list, cheap on cards.
    reactionCount: Int!
    # Number of comments. Loaded with the post list, cheap on cards.
    commentCount: Int!
    # Per-type counts in fixed display order (one query per post: use on the
    # single post page, not on lists).
    reactionCounts: [ReactionCount!]!
    # Up to 3 most-used reaction types, most used first (cards show these as
    # stacked emojis). Batched for the whole page by the posts query.
    topReactions: [ReactionType!]!
    # The given visitor's reaction on this post, or null.
    myReaction(visitorId: String): ReactionType
  }

  # A site a blog post can also be published on. The admin can add more.
  type Platform {
    id: ID!
    # URL-safe name; the /blog filter uses it.
    key: String!
    name: String!
    # Uploaded logo; null for the built-in ones (the frontend has their icons).
    logoUrl: String
  }

  # A topic group / series posts can belong to (AI Engineering, ...).
  type PostGroup {
    id: ID!
    # URL-safe name; the /blog filter uses it.
    key: String!
    name: String!
    # Published, already-live posts in the group (scheduled/drafts excluded).
    postCount: Int!
  }

  input PlatformInput {
    name: String!
    logoUrl: String
  }

  # LinkedIn-style reactions.
  enum ReactionType {
    LIKE
    LOVE
    HAHA
    INSIGHTFUL
    CELEBRATE
    WOW
  }

  type ReactionCount {
    type: ReactionType!
    count: Int!
  }

  # Reaction state of one post, as seen by one visitor.
  type PostReactions {
    postId: ID!
    # Every type in fixed order (LIKE, LOVE, HAHA, INSIGHTFUL, CELEBRATE, WOW),
    # zero counts included.
    counts: [ReactionCount!]!
    total: Int!
    myReaction: ReactionType
  }

  # Public comment. Deliberately has NO email field.
  type Comment {
    id: ID!
    postId: ID!
    name: String!
    # Plain text with line breaks. Render as text, never as HTML/markdown.
    body: String!
    # Posted by the blog author (valid admin token).
    isAuthor: Boolean!
    # Set on replies: the top-level comment being answered.
    parentId: ID
    createdAt: String!
  }

  # Admin view of a comment, including the private email and its post.
  type AdminComment {
    id: ID!
    postId: ID!
    name: String!
    email: String
    body: String!
    isAuthor: Boolean!
    parentId: ID
    # Who a reply answers. Null for top-level comments.
    parentName: String
    createdAt: String!
    postTitle: String!
    postSlug: String!
    postPublished: Boolean!
  }

  # One visitor action for the admin notification bell.
  enum ActivityKind {
    COMMENT
    REACTION
  }

  type ActivityItem {
    # Prefixed with the kind ("comment:<id>" / "reaction:<id>"), unique across both.
    id: ID!
    kind: ActivityKind!
    # ISO time of the action (a changed reaction counts as new).
    at: String!
    postTitle: String!
    postSlug: String!
    # COMMENT only.
    name: String
    body: String
    # REACTION only.
    reaction: ReactionType
  }

  input CommentInput {
    postId: ID!
    # Optional: blank shows as "Guest" (visitors skip the name field).
    name: String
    body: String!
    # Optional and private (admin only).
    email: String
    # Honeypot. Hidden in the form; any value means a bot (silently dropped).
    website: String
    # Admin only: the comment this one replies to.
    parentId: ID
  }

  type AuthPayload {
    token: String!
    email: String!
  }

  # Paginated post list. Why an envelope type (not just [Post]):
  # the client needs the total count to render page numbers without
  # firing a second query.
  type PostsPage {
    items: [Post!]!
    total: Int!
    page: Int!
    perPage: Int!
    totalPages: Int!
    hasNext: Boolean!
    hasPrev: Boolean!
  }

  input PostInput {
    title: String!
    slug: String!
    content: String!
    excerpt: String!
    coverImage: String
    coverVideo: String
    sourceUrl: String
    platformId: ID
    groupId: ID
    tags: [String!]!
    published: Boolean
    # Optional ISO timestamp, used only when published is true.
    # Future = scheduled, past = backdated. Omitted or null: keep the post's
    # existing past publishedAt, else publish now. Ignored (cleared) for drafts.
    publishedAt: String
  }

  # Moderation state of a visitor-submitted testimonial.
  enum TestimonialStatus {
    PENDING
    APPROVED
    REJECTED
  }

  # Public testimonial (approved only). Deliberately has NO email field.
  type PublicTestimonial {
    id: ID!
    name: String!
    designation: String!
    country: String!
    review: String!
    linkedinUrl: String
    # Absolute URL served by GET /images/:id, or null when no photo was given.
    photoUrl: String
    # ISO timestamp: approval time (falls back to submission time).
    date: String!
  }

  # Admin view of a submission, including the private email.
  type Testimonial {
    id: ID!
    name: String!
    designation: String!
    country: String!
    email: String!
    review: String!
    linkedinUrl: String
    photoImageId: String
    photoUrl: String
    status: TestimonialStatus!
    approvedAt: String
    createdAt: String!
    updatedAt: String!
  }

  input TestimonialSubmitInput {
    name: String!
    designation: String!
    country: String!
    email: String!
    review: String!
    # Optional. Must be https://linkedin.com/... or https://www.linkedin.com/...
    linkedinUrl: String
    # Optional. The id returned by POST /testimonial-photos.
    photoId: ID
    # Honeypot. Hidden in the form; any value means a bot (silently dropped).
    website: String
  }

  type SubmitTestimonialResult {
    ok: Boolean!
  }

  type Query {
    # Public — only live posts (published and publishedAt <= now), paginated,
    # newest publishedAt first.
    # Defaults: page 1, 10 per page. Caller can override via variables.
    # tag: exact tag match (DB-side, Postgres array 'has').
    # search: case-insensitive substring match on title/excerpt (DB-side).
    posts(page: Int, perPage: Int, tag: String, search: String, platform: String, group: String): PostsPage!
    # Groups in display order (admin picker; /blog shows those with posts).
    groups: [PostGroup!]!
    # Platforms for the /blog filter and the admin picker, in display order.
    platforms: [Platform!]!
    # Public — distinct tags across live posts, for the filter dropdown.
    tags: [String!]!
    # Public — single live post by slug (drafts and scheduled posts: null)
    post(slug: String!): Post
    # Admin only — every post including drafts
    allPosts: [Post!]!
    # Admin only — used by the edit page to load by id
    postById(id: ID!): Post
    # Public — approved testimonials, newest approval first (max 100).
    approvedTestimonials: [PublicTestimonial!]!
    # Admin only — all submissions, optionally filtered by status.
    testimonials(status: TestimonialStatus): [Testimonial!]!
    # Public — reaction counts of a published post plus the visitor's own
    # reaction (visitorId: the browser's random UUID; invalid ids are ignored).
    postReactions(postId: ID!, visitorId: String): PostReactions!
    # Public — comments of a published post, oldest first (max 500).
    comments(postId: ID!): [Comment!]!
    # Admin only — newest comments across all posts (default 50, max 200).
    adminComments(limit: Int): [AdminComment!]!
    # Admin only: newest visitor comments and reactions across all posts.
    adminActivity(limit: Int): [ActivityItem!]!
  }

  type Mutation {
    login(email: String!, password: String!): AuthPayload!
    createPost(input: PostInput!): Post!
    updatePost(id: ID!, input: PostInput!): Post!
    deletePost(id: ID!): Boolean!
    # Draft -> published now. Published -> draft. Scheduled -> published now.
    togglePublish(id: ID!): Post!
    # Public — saves a PENDING testimonial (validated, honeypot, 3 saved per
    # hour per IP, one pending per email) and emails the owner.
    submitTestimonial(input: TestimonialSubmitInput!): SubmitTestimonialResult!
    # Admin only — approve, reject, or move back to pending.
    setTestimonialStatus(id: ID!, status: TestimonialStatus!): Testimonial!
    # Admin only — deletes the submission and its photo.
    deleteTestimonial(id: ID!): Boolean!
    # Admin only — deletes every PENDING submission and its photo (spam
    # clean-up). Returns how many were deleted.
    deletePendingTestimonials: Int!
    # Public — sets the visitor's reaction to type, or removes it when type is
    # null. visitorId must be a UUID. Rate limited per IP, plus a tighter
    # per-IP-per-post limit on new reactions.
    react(postId: ID!, visitorId: String!, type: ReactionType): PostReactions!
    # Public — posts a comment immediately (honeypot, per-IP limits, max 2
    # links, name <= 80, body <= 2000). With an admin token it is marked as
    # the author's and skips the rate limits.
    addComment(input: CommentInput!): Comment!
    # Admin only.
    deleteComment(id: ID!): Boolean!

    # Admin only. Deleting a platform unlinks its posts (they keep everything else).
    createPlatform(input: PlatformInput!): Platform!
    deletePlatform(id: ID!): Boolean!

    # Admin only. Deleting a group ungroups its posts (nothing else changes).
    createGroup(name: String!): PostGroup!
    deleteGroup(id: ID!): Boolean!
    # Admin only. Quick edit from the post list: set (or clear, with null)
    # where a post is shared and the link there, without touching anything else.
    setPostPlatform(id: ID!, platformId: ID, sourceUrl: String): Post!
  }
`;
