import { gql } from '@apollo/client';

// Centralized mutations — same DRY rule as queries.

export const LOGIN = gql`
   mutation Login($email: String!, $password: String!) {
      login(email: $email, password: $password) {
         token
         email
      }
   }
`;

export const CREATE_POST = gql`
   mutation CreatePost($input: PostInput!) {
      createPost(input: $input) {
         id
         title
         slug
         excerpt
         tags
         published
         publishedAt
         scheduled
         createdAt
         updatedAt
      }
   }
`;

export const UPDATE_POST = gql`
   mutation UpdatePost($id: ID!, $input: PostInput!) {
      updatePost(id: $id, input: $input) {
         id
         title
         slug
         excerpt
         tags
         published
         publishedAt
         scheduled
         updatedAt
      }
   }
`;

export const DELETE_POST = gql`
   mutation DeletePost($id: ID!) {
      deletePost(id: $id)
   }
`;

export const TOGGLE_PUBLISH = gql`
   mutation TogglePublish($id: ID!) {
      togglePublish(id: $id) {
         id
         published
         publishedAt
         scheduled
         updatedAt
      }
   }
`;

// Public — visitor testimonial, saved as PENDING until approved in /admin.
export const SUBMIT_TESTIMONIAL = gql`
   mutation SubmitTestimonial($input: TestimonialSubmitInput!) {
      submitTestimonial(input: $input) {
         ok
      }
   }
`;

// Admin — approve / reject / move back to pending.
export const SET_TESTIMONIAL_STATUS = gql`
   mutation SetTestimonialStatus($id: ID!, $status: TestimonialStatus!) {
      setTestimonialStatus(id: $id, status: $status) {
         id
         status
         approvedAt
         updatedAt
      }
   }
`;

export const DELETE_TESTIMONIAL = gql`
   mutation DeleteTestimonial($id: ID!) {
      deleteTestimonial(id: $id)
   }
`;

// Admin — spam clean-up: deletes every pending submission. Returns the count.
export const DELETE_PENDING_TESTIMONIALS = gql`
   mutation DeletePendingTestimonials {
      deletePendingTestimonials
   }
`;

// Public — toggle / switch this visitor's reaction. Returns the full new state.
export const REACT = gql`
   mutation React($postId: ID!, $visitorId: String!, $type: ReactionType) {
      react(postId: $postId, visitorId: $visitorId, type: $type) {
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

// Public — post a comment (visible immediately). With an admin token the
// comment is marked as the author's.
export const ADD_COMMENT = gql`
   mutation AddComment($input: CommentInput!) {
      addComment(input: $input) {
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

// Admin — delete any comment.
export const DELETE_COMMENT = gql`
   mutation DeleteComment($id: ID!) {
      deleteComment(id: $id)
   }
`;

// Admin: add a platform (name + optional uploaded logo) to the "Shared on" list.
export const CREATE_PLATFORM = gql`
   mutation CreatePlatform($input: PlatformInput!) {
      createPlatform(input: $input) {
         id
         key
         name
         logoUrl
      }
   }
`;

// Admin: remove a platform. Its posts are unlinked, nothing else changes.
export const DELETE_PLATFORM = gql`
   mutation DeletePlatform($id: ID!) {
      deletePlatform(id: $id)
   }
`;

// Admin: quick "Shared on" edit from the post list (platform + link only).
export const SET_POST_PLATFORM = gql`
   mutation SetPostPlatform($id: ID!, $platformId: ID, $sourceUrl: String) {
      setPostPlatform(id: $id, platformId: $platformId, sourceUrl: $sourceUrl) {
         id
         sourceUrl
         platform {
            id
            key
            name
            logoUrl
         }
      }
   }
`;

// Admin: add a topic group from the editor.
export const CREATE_GROUP = gql`
   mutation CreateGroup($name: String!) {
      createGroup(name: $name) {
         id
         key
         name
         postCount
      }
   }
`;

// Admin: remove a group. Its posts become ungrouped, nothing else changes.
export const DELETE_GROUP = gql`
   mutation DeleteGroup($id: ID!) {
      deleteGroup(id: $id)
   }
`;
