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
    # Optional link to the original social post (LinkedIn/FB/Instagram…).
    # The frontend derives the platform logo from the URL's hostname.
    sourceUrl: String
    # Computed field: prefers the explicit coverImage, else the first image found
    # inside the markdown content. Lets the list view show a thumbnail without
    # the author having to set a cover separately.
    thumbnailUrl: String
    tags: [String!]!
    published: Boolean!
    createdAt: String!
    updatedAt: String!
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
    sourceUrl: String
    tags: [String!]!
    published: Boolean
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
    # Public — only published posts, paginated, newest first.
    # Defaults: page 1, 10 per page. Caller can override via variables.
    # tag: exact tag match (DB-side, Postgres array 'has').
    # search: case-insensitive substring match on title/excerpt (DB-side).
    posts(page: Int, perPage: Int, tag: String, search: String): PostsPage!
    # Public — distinct tags across published posts, for the filter dropdown.
    tags: [String!]!
    # Public — single published post by slug
    post(slug: String!): Post
    # Admin only — every post including drafts
    allPosts: [Post!]!
    # Admin only — used by the edit page to load by id
    postById(id: ID!): Post
    # Public — approved testimonials, newest approval first (max 100).
    approvedTestimonials: [PublicTestimonial!]!
    # Admin only — all submissions, optionally filtered by status.
    testimonials(status: TestimonialStatus): [Testimonial!]!
  }

  type Mutation {
    login(email: String!, password: String!): AuthPayload!
    createPost(input: PostInput!): Post!
    updatePost(id: ID!, input: PostInput!): Post!
    deletePost(id: ID!): Boolean!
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
  }
`;
