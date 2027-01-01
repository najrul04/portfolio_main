# Project Documentation — Portfolio Monorepo

> Living documentation for this repo. Every time a feature is added or changed,
> the relevant section here is updated (and a line is added to the Change History
> at the bottom). Kept current by Claude via `/update-docs` and automatically
> after each change set.

---

## 1. Overview

Personal portfolio + blog, rebuilt from a legacy Vite/React app into a monorepo:

| App | Stack | Dev port |
|---|---|---|
| `frontend/` | Next.js 16 (App Router, Turbopack), React 19, TypeScript, Apollo Client | 3000 |
| `backend/` | Express + Apollo Server 5, Prisma, PostgreSQL, JWT | 4000 by default (`PORT` env overrides — local `.env` uses 4001) |

### Deployment (live as of 2026-07-05)

- **Frontend:** Vercel project `portfolio-main-frontend`, Root Directory
  `frontend/`, Next.js preset. **najrul.com** deploys from `main`;
  **testing.najrul.com** (Namecheap CNAME `testing` → cname.vercel-dns.com) is
  assigned to the `staging` branch. Workflow: verify on testing.najrul.com
  before merging `staging` → `main`.
- **Backend:** Render free-tier web service `portfolio-backend-staging`
  (https://portfolio-backend-staging.onrender.com), deploys from `staging`.
  Free tier sleeps when idle → first request after a quiet period takes
  ~20–30s. `CORS_ORIGIN` on Render must list every frontend origin
  (najrul.com is in; add testing.najrul.com when it goes live).
- **Database:** Neon Postgres, project `portfolio`, branch `production`.
- **Vercel env vars (Production + Preview, NOT marked Sensitive):**
  `NEXT_PUBLIC_GRAPHQL_URL` = backend URL + `/graphql`,
  `NEXT_PUBLIC_API_URL` = backend URL. (The legacy `VITE_*` vars were saved as
  Sensitive and are permanently unreadable — that's why the new ones aren't.)
- **Admin password resets** run locally against prod:
  `DATABASE_URL='<neon-url>' ADMIN_EMAIL_NEW=... ADMIN_PASSWORD_NEW='...' npm run -w backend admin:update`

## 2. Repository layout

```
frontend/
  app/                  # App Router pages
    page.tsx            #   / — homepage (all portfolio sections)
    blog/page.tsx       #   /blog — post list
    blog/[slug]/page.tsx#   /blog/:slug — single post (opens in new tab from list)
    admin/page.tsx      #   /admin — login + post management
    api/contact/route.ts#   POST /api/contact — contact form → Resend email
    resume/page.tsx     #   /resume — PDF viewer + download (new tab from CTA)
    layout.tsx          #   root layout
    providers.tsx       #   Apollo + auth providers
  components/
    sections/           # homepage sections (Header, About, Skills, Experience,
                        #   Portfolio, Testimonials, CTA, Contact, Footer…)
    blog/               # LoginForm, MarkdownEditor, PostForm, PostPreview, Pagination
    layout/             # Nav, PreLoader
    ui/                 # Badge, Button, Card, Input, Textarea, Spinner, etc.
    hoc/SectionWrapper.tsx
  lib/
    apollo-client.ts    # Apollo singleton + JWT auth link (token in localStorage)
    auth-context.tsx    # React auth state
    graphql/            # ALL GraphQL operations (queries.ts / mutations.ts) —
                        #   no inline gql in components
    animation.ts, motion.ts, constants.ts, utils/slug.ts
  styles/
    tokens.css          # SINGLE SOURCE OF TRUTH for colors/sizes/radii
    globals.css         # base/element rules
    sections/*.css      # per-section styles, aggregated by sections/index.css;
                        #   must reference var(--token), never literal colors

backend/
  src/
    index.ts            # Express + Apollo bootstrap, CORS, /health probe
    schema/typeDefs.ts  # GraphQL schema
    schema/resolvers/   # auth.resolver.ts, post.resolver.ts
    routes/images.ts    # REST image upload/serve (multipart via multer)
    middleware/auth.middleware.ts  # JWT parsing → context.user
    lib/                # jwt.ts, password.ts (bcrypt), prisma.ts
    seed.ts             # npm run seed
    updateAdmin.ts      # npm run admin:update
  prisma/schema.prisma  # Post, Admin, Image models
```

## 3. Backend

- **GraphQL** at `/graphql` (Apollo Server 5 via `expressMiddleware` from `@as-integrations/express4`). Per-request
  context = `{ prisma, user }`; `user` comes from parsing the
  `Authorization: Bearer <JWT>` header.
- **Auth:** single `Admin` row (email + bcrypt hash). Login mutation returns a JWT;
  admin-only mutations check `context.user`.
- **Images (REST, not GraphQL):** `routes/images.ts` handles multipart upload with
  multer and serves images back with the stored `mimeType`. Images are stored as
  Postgres `bytea` in the `Image` table so the whole site state lives in one DB.
  Files over 2MB arrive in pieces (`/images/uploads/...`) and live in `ImageChunk`
  (their `Image.data` is empty). Every file is served 512KB at a time
  (`lib/imageStorage.ts`): never load a whole file, Render has only 512MB of RAM.
  The router is mounted **before** `express.json` on its path — multer must read
  the multipart stream first.
- **CORS:** `CORS_ORIGIN` env is a comma-separated origin list
  (default `http://localhost:5173,http://localhost:3000`).
- **Health check:** `GET /health` → `{ status: "ok" }` (used by Render).
- **Public queries:** `posts(page, perPage, tag, search)` — paginated (10/page
  default, capped at 50), filters run DB-side (Prisma `where`: exact tag match
  via array `has`, case-insensitive search on title/excerpt); `tags` — distinct
  tags across published posts (for the blog filter dropdown).
- **Tag normalization:** `createPost`/`updatePost` split tag input on
  commas/whitespace, strip leading `#`, dedupe. Migration `20260705120000`
  repaired legacy rows and backfilled `Post.number` by `createdAt`.
- **Migrations on prod:** Render's build does NOT run migrations — after adding
  one, run `DATABASE_URL='<neon-url>' npx prisma migrate deploy` from
  `backend/` before (or right after) deploying the backend.
- **Database models** (`prisma/schema.prisma`):
  - `Post` — unique `number` (creation-order, assigned max+1 in createPost,
    never renumbered on delete), title, unique `slug`, raw-markdown `content`,
    excerpt, optional coverImage, `tags String[]`, `published` flag; indexed on
    `[published, createdAt]` for listing queries.
  - `Admin` — email + passwordHash.
  - `Image` — filename, mimeType, `data Bytes`, denormalized `size`.
  - `Testimonial` — visitor-submitted review: name, designation, country,
    email (admin-only, never public), review, optional `linkedinUrl` and
    `photoImageId` (points at an `Image` row named `testimonial-photo.*`),
    `status` enum `PENDING | APPROVED | REJECTED`, `approvedAt`. Indexed on
    `[status, createdAt]`. Migration `20261129120000_add_testimonials`.
- **Blog social (reactions, comments, LinkedIn import):** models `PostReaction`
  (unique per `postId` + `visitorId`, enum `ReactionType` LIKE/LOVE/HAHA/
  INSIGHTFUL/CELEBRATE/WOW) and `Comment` (name, optional private email, body,
  `isAuthor`), both cascade-deleted with their Post. Migration
  `20261130120000_blog_social`. `Post` gains `reactionCount`/`commentCount`
  (loaded with the post query, no N+1), `reactionCounts`, `myReaction(visitorId)`.
  Public: `postReactions`, `comments`, `react(postId, visitorId, type)` (type null =
  remove; sets end state so double clicks can't undo each other), `addComment`
  (honeypot `website`, max 2 links, 2-2000 chars; an admin JWT marks it Author).
  Admin: `adminComments`, `deleteComment`. Limits in `rateLimit.ts`. LinkedIn backup:
  admin REST `POST /admin/linkedin-import` (multipart `file` = export ZIP or
  `Shares.csv`, `publish`, `dryRun`), parsed with hand-written `lib/csv.ts` +
  `lib/zip.ts` (Node zlib, zip-bomb cap, no ZIP64); `lib/linkedinImport.ts` dedupes
  by LinkedIn post id in `sourceUrl`, numbers new posts by date, one `createMany`.
- **Testimonial submissions:** public `submitTestimonial` mutation +
  public `POST /testimonial-photos` (multipart field `photo`, 2MB, JPEG/PNG/WebP
  checked by magic bytes, returns `{ id }`). Public `approvedTestimonials`
  query (type `PublicTestimonial`, no email). Admin: `testimonials(status)`,
  `setTestimonialStatus`, `deleteTestimonial`, `deletePendingTestimonials`.
  Abuse limits (`src/lib/rateLimit.ts`, in-memory per IP, reset on restart):
  20 attempts/h, 3 saved submissions/h, 5 photo uploads/h; honeypot field
  `website`; one pending submission per email; 200-pending cap. A testimonial
  photo is served by `GET /images/:id` only once its testimonial is APPROVED;
  the admin panel gets HMAC-signed 1h preview links (keyed on `JWT_SECRET`).
  Unattached photos older than 1h are cleaned up (`src/lib/testimonialPhotos.ts`).
  New submissions email the owner via Resend from the backend
  (`src/lib/mailer.ts`, fire-and-forget: the row is saved even if email fails).
  `app.set('trust proxy', 1)` so `req.ip` is the real client IP on Render.
- **Scripts:** `dev` (nodemon + ts-node), `predev` (auto-frees the port — see
  §7), `build` (tsc + prisma generate), `seed`, `admin:update`,
  `prisma:migrate`, `prisma:studio`.
- **Startup/shutdown hardening (`src/index.ts`):** `EADDRINUSE` is caught and
  reported with an actionable message instead of a stack trace; `SIGINT`/`SIGTERM`
  handlers close the HTTP server explicitly so the process never exits while
  still holding the port.

## 4. Frontend

- **Pages:** homepage (`/`) renders all portfolio sections; `/blog` lists
  published posts with server-side pagination (10/page), a debounced search box
  + tag dropdown (both filter in the DB), per-post creation numbers (`#4`), and
  cover images with a shimmer/spinner loading state
  (`components/blog/CoverImage.tsx`) that fades in on load and collapses on
  error; `/blog/[slug]` renders a post's markdown
  (react-markdown + remark-gfm); `/admin` is the login + post CRUD area with a
  markdown editor and live preview; its post table is numbered and has
  client-side search (title/slug/tag) + a status filter.
- **Data layer:** one Apollo Client singleton (`lib/apollo-client.ts`) with an
  auth link that reads the JWT from `localStorage` (`AUTH_TOKEN_KEY`) on every
  request. Default fetch policy is `cache-and-network` so admin edits/deletes
  never leave stale rows. GraphQL endpoint comes from `NEXT_PUBLIC_GRAPHQL_URL`
  (falls back to `http://localhost:4000/graphql`).
- **Styling system (most important convention):** design tokens live in
  `styles/tokens.css`; changing a value there must cascade everywhere. No
  hardcoded colors/sizes/radii anywhere else. Per-section CSS files consume
  tokens via `var(--token)`.
- **Animations:** GSAP, Swiper, tsParticles, AOS, framer-motion, typewriter —
  kept faithful to the live legacy site. Homepage entrance animations were
  deliberately toned down (commit `425d576`). The preloader overlay is removed
  from the DOM only after its CSS fade-out fires `animationend`
  (`lib/animation.ts`) — never on a fixed timer, which used to cut it off
  mid-fade. Work-experience timeline cards slide in on scroll (odd from the
  left, even from the right) via an IntersectionObserver in
  `components/sections/Experience.tsx` + rules in
  `styles/sections/experience.css`; the timeline library's own reveal stays
  disabled (`animate={false}`) because its sensor doesn't fire under the App
  Router.
- **Contact form (Resend):** the form POSTs to the Next.js route
  `app/api/contact/route.ts`, which calls Resend's REST API server-side
  (`RESEND_API_KEY` never reaches the browser). Replaced EmailJS 2026-07-06 —
  its Gmail OAuth grant expired and every submission had been failing silently
  (verified live: 412 "Gmail_API: Invalid grant"). The route validates input,
  sends plain-text email (no HTML injection surface), sets `reply_to` to the
  visitor's address, and drops bot submissions via a hidden "company" honeypot
  field (returns fake success). The form shows real states now: button disables
  to "Sending...", green success note (form clears only then), red failure note
  telling the visitor to email directly (typed message is preserved).
  Until najrul.com is verified in Resend, sender must stay
  `onboarding@resend.dev` and Resend only delivers to the account owner's own
  email — sign up with the inbox that should receive the messages.
- **Blog post page:** `components/blog/PostReactions.tsx` (anonymous visitor id
  from `lib/visitorId.ts`, optimistic, one request in flight), `ShareBar.tsx` (copy
  link, LinkedIn, X, WhatsApp, Facebook, native share), `PostComments.tsx`. Blog
  list cards show reaction + comment counts. `/admin` gains "Import from LinkedIn"
  (`components/admin/LinkedInImportPanel.tsx`: preview via dry run, flags possible
  duplicates, then import) and a Comments tab (`CommentsPanel.tsx`). The dock's
  Blog link opens in a new tab.
- **Scheduled posting (2026-11-30):** the post editor's Visibility box offers
  Draft / Publish now / Schedule. Schedule shows a native `datetime-local`
  picker in the admin's own timezone (shown as a hint); the form converts it to
  a UTC ISO instant and refuses an empty or past time inline. `Post.publishedAt`
  (nullable, migration `20261130130000_scheduled_posts`, backfilled from
  `createdAt` for already-published posts) holds the go-live instant; a post is
  **live** only when `published = true AND publishedAt <= now()`, applied by one
  helper (`backend/src/lib/postVisibility.ts`) on every public read (posts list,
  tags, post by slug, reactions/comments access). **No cron or job runner:**
  visibility is computed at read time, so a sleeping Render instance cannot
  "miss" a publish; the first request after the time sees the post. Public lists
  sort by `publishedAt desc` and show `publishedAt` (fallback `createdAt`) as the
  post date. "Publish now" on an already-live post sends `publishedAt: null`, so
  the backend keeps its original date. `/admin` shows a blue
  `Scheduled · <local date time>` badge (server-computed `scheduled` field), a
  Scheduled status filter, and the eye toggle on a scheduled post publishes it
  now. Caching: public blog data is fetched client-side by Apollo
  (`cache-and-network`), so a post appears on the next visit after its time;
  only the post page's OG metadata (`app/blog/[slug]/layout.tsx`,
  `revalidate: 300`) can lag up to 5 minutes after go-live.
- **Admin post editor (2026-11-30):** `PostForm.tsx` is a Substack-style
  writing mode: a sticky top bar (back arrow, save status at left; Post
  settings, Preview and the primary action at right), a sticky formatting
  toolbar, then a borderless auto-growing Title, subtitle (the excerpt) and
  body (`lib/useAutoGrow.ts`) inside the same card and typography as the
  published article, so writing looks like the finished post. Slug, tags,
  original post link and Draft / Publish now / Schedule live in a "Post
  settings" panel (collapsible below the editor, a sticky side column at
  1200px+). **Cover image:** `components/blog/CoverImageField.tsx` uploads from
  the PC (click or drag and drop) through the shared `lib/uploadImage.ts`
  (same `POST /images` endpoint, 5MB cap and checks the markdown editor uses),
  with a "use a link instead" fallback. **Local draft autosave:** the form is
  copied to `localStorage` (`admin_post_draft:<id|new>`, 800ms debounce, also
  flushed on unmount) and restored with a notice; the copy is cleared on a
  successful save or discard and put back if a save fails. The admin
  section panels (Posts / Comments / Testimonials) now stay mounted and are
  hidden instead of unmounted, so switching tabs never loses an open post.
  **Posts list:** Published / Scheduled / Drafts sub-tabs with counts (they
  follow the search); a scheduled post moves to Published once its time
  passes. Both tab rows support arrow, Home and End keys. The floating
  bottom dock (`Nav.tsx`) is hidden on `/admin`.
- **Testimonials:** `components/sections/Testimonials.tsx` merges the static
  `testimonialData` with `approvedTestimonials` from the backend (falls back to
  static only if the backend is down), shows the total count, and a "+" button
  opens `TestimonialFormModal.tsx` (photo upload with preview, honeypot; backdrop
  click does not close it, X/Esc do). Approved entries use source `'Website'`.
  `/admin` has a Testimonials tab (`components/admin/TestimonialsPanel.tsx`):
  approve / reject / delete, plus "Delete all pending" for spam.

## 5. Environment variables

| App | Variable | Purpose |
|---|---|---|
| backend | `DATABASE_URL` | Postgres connection string |
| backend | `PORT` | listen port (default 4000; local dev uses 4001) |
| backend | `CORS_ORIGIN` | comma-separated allowed origins |
| backend | `PUBLIC_API_URL` | optional public backend address used in upload URLs (set it locally to the Render URL, since local dev writes to the live database; unset on Render, where the request host is already right) |
| backend | `JWT_SECRET` | JWT signing secret (also signs admin testimonial photo preview links) |
| backend | `RESEND_API_KEY` | Resend key for the new-testimonial email to the owner (same key as the frontend; without it submissions still save, no email) |
| backend | `CONTACT_TO_EMAIL` / `CONTACT_FROM_EMAIL` | optional, same defaults as the contact form |
| backend | `ADMIN_PANEL_URL` | link in the new-testimonial email (default `https://najrul.com/admin`) |
| frontend | `NEXT_PUBLIC_GRAPHQL_URL` | GraphQL endpoint (inlined into bundle) |
| frontend | `RESEND_API_KEY` | Resend API key for the contact form (server-side only — no `NEXT_PUBLIC`; set in `.env.local` and on Vercel) |
| frontend | `CONTACT_TO_EMAIL` | contact form recipient (optional, defaults to nazrul2517@gmail.com — must be the Resend account owner email until the domain is verified) |
| frontend | `CONTACT_FROM_EMAIL` | contact form sender (optional; leave unset until najrul.com is verified in Resend) |

## 6. Conventions (enforced)

- Strict TypeScript, no `any`.
- Non-trivial decisions get a `// WHY:` comment.
- GraphQL operations only in `frontend/lib/graphql/`.
- Tokens-only CSS (see §4).
- Local `npm run build` must pass before anything is pushed that auto-deploys.
- Claude never runs git — the user reviews diffs and commits/pushes personally.

## 7. Troubleshooting

- **`EADDRINUSE` on backend start — now auto-fixed.** Two historical causes:
  an orphaned `ts-node` child left behind by nodemon on Windows, and running
  `npm run dev` both at the repo root (which already starts the backend via
  concurrently) and inside `backend/`. The `predev` script
  (`backend/scripts/free-port.cjs`) now runs before every `npm run dev`: it
  finds whatever is listening on the port, kills it **only if it is this
  repo's backend**, and logs what it did. If the port is held by an unrelated
  app it warns and leaves it alone — stop that app or change `PORT` in
  `backend/.env`.
- **Run only ONE dev entrypoint at a time:** either `npm run dev` at the root
  (backend + frontend together) or the per-app dev scripts — not both.

## 8. Open items — pick up here (state as of 2026-07-06)

**Branch state:** the 2026-07-05 portfolio rebuild is fully shipped — PR #18
merged `feature/portfolio-media-rebuild` → `staging`, PR #19 merged `staging` →
`main`; najrul.com serves it. Real MonuDesk tags + monudesk.com/remembertag.com
demo links went in before the merge. Uncommitted on `staging`: the 2026-07-06
contact-form Resend migration (see Change History).

**Short-term to-dos:**

1. **Finish the Resend setup (contact form is dead until this is done):**
   create a Resend account with nazrul2517@gmail.com, create an API key, put it
   in `frontend/.env.local` and on Vercel (`RESEND_API_KEY`, Production +
   Preview), test locally, then commit/push the migration. Optionally verify
   najrul.com in Resend (2 DNS records at Namecheap) and set
   `CONTACT_FROM_EMAIL` for a branded sender.
2. **Rotate the Neon DB password** — the connection string (incl. password) was
   pasted into a chat session on 2026-07-05. Neon → Roles → reset
   `neondb_owner` password, then update `DATABASE_URL` on Render → Environment.
3. **testing.najrul.com** — Vercel domain + Namecheap CNAME (`testing` →
   cname.vercel-dns.com) may still need to be added/verified; once live, append
   `,https://testing.najrul.com` to `CORS_ORIGIN` on Render.
4. Second Vercel project `portfolio-naj` is probably redundant — verify and
   delete to stop duplicate PR checks.
5. ~20 Skills icons still hotlink external sites (only CSS/JS/Netlify/
   VS Code were localized after their links rotted); Go High Level even uses
   the flaky `i.ibb.co.com` domain variant — localize the rest into
   `public/assets/skills/`.
6. Review the portfolio card descriptions (drafted, plain-HR-language) and
   the Monudesk experience bullets — user's voice, user should approve.
7. Verify the source-badge feature live: edit a post in /admin, paste its
   LinkedIn URL into "Original post link", check the badge on the blog card.
8. Soundmade project card still has no demo/GitHub links (intentional for now).

**Feature backlog:**

- Blog categories + search UI polish (server-side tag/search filters shipped
  2026-07-05; categories concept TBD).
- **AI semantic search over blog posts (RAG):** embed post content with an LLM
  embeddings API, store vectors in PostgreSQL via `pgvector`, and answer
  natural-language queries against the blog. Goals: (a) a live, demonstrable
  AI feature on the portfolio, (b) legitimate resume claims for RAG / vector
  DB / LLM API integration. Builds on the planned blog search above — do after
  first prod deploy.

---

## Change History

Newest first. One line per change set: date — what & why.

- **2026-12-24**: **FinnyPi replaces NeoTec Digital in the work timeline.** New entry in
  `lib/constants.ts` (California, United States; UI-focused bullets) with its logo in
  `public/assets/company/finnypi.webp`, dated December 2023 - PRESENT. The NeoTec
  CEO's testimonial is unchanged.
- **2026-12-23**: **Large uploads no longer crash the backend.** A 50MB video sent in one request
  peaked at about 1GB of memory (Prisma copies the bytes several times) and killed the 512MB Render
  instance. Files over 2MB now upload in 2MB pieces with retries, a progress percentage and Cancel
  (`lib/uploadImage.ts`, `lib/useMediaUpload.ts`, replaces `useVideoCompression.ts`), stored in the
  new `ImageChunk` table: migration `20261223150000_image_chunks`, run `prisma migrate deploy`
  before the backend, and the backend before the frontend. Serving reads 512KB at a time with at
  most 3 reads in parallel, for older files too. Measured: 183MB peak for the upload, 221MB with 30
  simultaneous viewers. Database errors in the image routes now return a 500 instead of stopping
  the process. Unfinished uploads are deleted after a day, on the next completed upload.
- **2026-12-23**: **Author replies to blog comments.** Logged in as admin, every comment has a Reply
  button on the post page and in the admin Comments tab (`components/blog/CommentReplyForm.tsx`).
  Replies are public, indented under the comment, with the Author badge. New nullable
  `Comment.parentId` (self relation, ON DELETE CASCADE), migration `20261223120000_comment_replies`:
  run `prisma migrate deploy` before deploying the backend, and the backend before the frontend.
  `addComment` takes an admin-only `parentId`; one nesting level (a reply to a reply joins the same
  thread). An admin comment without a name shows as "Najrul Islam" instead of "Guest". No emails are
  sent to commenters.
- **2026-12-22**: **Videos over 50MB are compressed in the browser.** Picking a bigger MP4, WebM or
  MOV (cover video or the editor's video dialog) re-encodes it to an H.264 MP4 just under the cap
  before uploading, with a percentage and a Cancel button. Nothing is trimmed. `lib/compressVideo.ts`
  uses Mediabunny (new dependency, lazy loaded) on top of WebCodecs: bitrate comes from the video's
  length; 60fps drops to 30 and then the resolution steps down only when the bitrate is too low for
  the picture; small AAC audio is copied as is; location and device tags are dropped. An overshoot is
  retried with a lower bitrate. Shared through `lib/useVideoCompression.ts`. Videos under 50MB upload
  untouched and the backend cap is unchanged. Saving is blocked while cover media is uploading.
  Needs WebCodecs (current Chrome or Edge recommended); very long videos (about 35+ minutes) and
  formats the browser can't decode show an error.
- **2026-12-12**: **Post groups (topic series).** New `PostGroup` table (key, name, sortOrder;
  "Group" is an SQL keyword) and `Post.groupId` (ON DELETE SET NULL), migration
  `20261212140000_post_groups`. One group per post; tags stay for keywords. Editor picker
  (`components/blog/GroupPicker.tsx`): None / each group / "+ New group" (admin-only
  `createGroup`), x removes one (`deleteGroup`, posts become ungrouped). Public `groups` query
  returns `postCount` of live posts; /blog shows group tabs (All, then groups with published posts)
  above the search, filters with `posts(group: key)`, and keeps the choice in `?group=` so a group
  can be linked to (the post page's group label links there). Cards, Latest writing and the admin
  list show the group as a small uppercase label.
  /blog also shows the total number of published posts as a badge next to the title (and on the
  All tab), from a tiny `POST_TOTAL` query, plus "3 of 12 posts" while a search or filter is on.
- **2026-12-12**: **Backdated posts ("Earlier date").** A 4th Visibility option in the editor
  (`PostForm.tsx`) for posts first shared elsewhere: live now, but `publishedAt` is the past date
  picked, so the post sorts among older ones on /blog, Latest writing and the admin list (the
  server already accepted a past `publishedAt`). `DateTimePicker` gained `direction="past"`
  (future days disabled, "Yesterday / 1 month / 6 months / 1 year ago" presets, "Shows as posted
  10 months ago" summary), plus year-jump arrows and month/year wording in its relative time.
  Editing a live post and picking Earlier date starts from its current date. Note: the post
  number (#) is still creation order, so a backdated post keeps the next number.
- **2026-12-12**: **/blog loads 8 posts, then the next 8 as you scroll.** Page-number buttons
  replaced by infinite scroll in `app/blog/page.tsx`: same paged `posts` query (perPage 8), batches
  accumulate in state (page 1 replaces, later pages append, deduped by id), and an
  IntersectionObserver sentinel 200px below the list asks for the next page. Skeleton cards show
  while a batch loads; search, tag and platform filters reset to page 1. `Pagination.tsx` is no
  longer used by /blog.
- **2026-12-12**: **Themed popups instead of the browser's.** `components/ui/DialogProvider.tsx`
  (mounted in `app/providers.tsx`) gives every page `useDialog()` with `confirm()` and `notify()`,
  both promise-based. Replaces every `window.confirm`/`window.alert` (post, comment, testimonial and
  platform deletes, discard changes, upload and save errors). Cancel is focused on destructive
  dialogs so a stray Enter never deletes; Esc and clicking outside cancel. Styles in
  `styles/sections/app-dialog.css`. The admin post list also gained a "Shared on" column:
  just the platform logo (the site's own logo, `components/blog/SiteLogo.tsx` from
  `app/icon.svg`, when the post is only on the blog; amber dot when there is no link yet). Clicking
  it opens a menu (`components/admin/PlatformCell.tsx`) to pick the platform and paste the link,
  saved by the admin-only `setPostPlatform(id, platformId, sourceUrl)` mutation without opening
  the editor.
- **2026-12-12**: **Admin notification bell.** A bell in the admin header
  (`components/admin/NotificationBell.tsx`) shows a red count of new likes/reactions and visitor
  comments, and opens a list (who, what, which post, when; each links to the post). New admin-only
  `adminActivity(limit)` query merges the newest comments (own replies excluded) and reactions
  (by `updatedAt`, so a changed reaction counts). No notifications table: the feed is built from
  existing rows, and "read up to" is stored in the admin's browser (`admin_activity_seen_at`).
  Polls every 60s while the admin is open.
- **2026-12-12**: **Blog platforms (LinkedIn, LinkedIn newsletter, Substack, plus your own).**
  New `Platform` table (key, name, optional uploaded `logoUrl`, sortOrder), seeded with linkedin,
  linkedin-newsletter and substack; `Post.platformId` links to it (ON DELETE SET NULL). Migrations
  `20261212120000_add_post_platform` (first try, an enum) and `20261212130000_platforms_table`
  (moves to the table and drops the enum). Picked in the editor's "Shared on" logo buttons
  (`components/blog/PlatformPicker.tsx`), not guessed from the link, because Substack can use a
  custom domain and a LinkedIn post and newsletter share a host; pasting a recognisable link
  pre-selects one. "+ Add platform" (name + optional logo) calls admin-only `createPlatform`; the
  x on a chip calls `deletePlatform`. Public `platforms` query feeds the /blog filter buttons
  (`posts(platform: key)`), so new platforms appear there and on cards with no deploy. Built-in
  icons live in `lib/platforms.ts`, uploaded logos render via `PlatformLogo`; brand colours are
  tokens. Cards show one line of tags: at most 2 (+N for the rest), each cut at 30 characters with "..."
  (`truncateText` in `lib/blogText.ts`). LinkedIn imports are linked to the linkedin platform.
- **2026-12-12**: **Reactions, comments and Share on blog cards.** /blog and the home page's Latest
  writing cards show the top reaction emojis stacked with the total, plus the comment count
  (`components/blog/CardEngagement.tsx`), and a Share button (`CardShareButton.tsx`: native share
  sheet on touch devices, copy link elsewhere). New `Post.topReactions` field (up to 3 types, most
  used first), batched for the whole page by the `posts` query with one `groupBy`
  (`loadTopReactions` in `social.resolver.ts`), so lists stay free of N+1. Reaction emojis moved to
  `lib/reactions.ts`, shared with `PostReactions`. Each card ends in one strip (`.card_actions`, a
  sibling of the card link): number + date, reaction and comment pills, then source badge and Share
  (icon-only on narrow cards via a container query). /blog grid rows stretch to equal height with
  16:9 covers so strips line up. PDF previews carry a `#page` URL marker; `CoverImage` shows those
  whole on a blurred copy of themselves (`.is-whole`) instead of cropping, while normal 4:5 photos
  still fill the box.
  Post #8's PDF preview was generated once with the same renderer and attached on the live
  database. Styles: `styles/sections/card-engage.css`. Also
  repaired the `http://localhost:4001` upload URLs in posts #1, #5, #7 on the live database
  (backup of the old values kept locally, outside the repo).

- **2026-12-12**: **PDF first page as the post card picture, and public upload URLs.** Inserting a PDF
  now renders page 1 in the browser (`lib/pdfThumbnail.ts`, pdf.js via the shared `lib/pdfjs.ts`
  loader), uploads it as webp and embeds `![Title](url#pdf "thumb-url")`, the same title slot
  video embeds use for their poster. Saving a post adds a thumbnail to any older PDF embed without
  one (button reads "Preparing PDF preview..." meanwhile); failures never block insert or save.
  `extractFirstImageUrl` (so `thumbnailUrl` on /blog, Latest writing and the admin list) now uses
  that thumbnail for `#pdf` and `#video` embeds. Uploads build their URL from `PUBLIC_API_URL`
  when set: local dev writes to the live database, and `http://localhost:4001/...` URLs saved from
  localhost were broken on najrul.com (posts #7, #5, #1).

- **2026-12-09**: **Editor buttons fixed and restyled.** The global `.btn` rule (globals.css,
  `@layer components`) is emitted after the section CSS, so `.post_editor_preview_btn` /
  `.post_editor_primary` / `.admin_action_btn` lost their `display: inline-flex` and the icon sat
  glued to its label ("Edit", "Preview", "Sign out"). Selectors are now `.btn.<class>` so they win
  on specificity. Edit/Preview and Save/Publish/Update are 2.5rem pills; the primary keeps the
  gradient with white text and a soft glow on hover instead of the global white flash.

- **2026-12-07**: **Custom schedule picker.** The native `datetime-local` popup (unstylable, looked
  out of place) is replaced by `components/blog/DateTimePicker.tsx`: a trigger showing the chosen
  date and time, and a panel with quick picks (In 1 hour, Tonight 8 PM, Tomorrow 9 AM, Next Mon
  9 AM), a month calendar (past days disabled), hour/minute steppers (5-minute steps, arrow keys
  work) with an AM/PM toggle, and a "Goes live in ..." summary. Same value format
  (`YYYY-MM-DDTHH:mm`), so `PostForm` validation is unchanged. The panel is `position: fixed` from
  the trigger's rect because the settings sidebar scrolls and would clip it. Styles:
  `styles/sections/date-time-picker.css` (tokens only).

- **2026-12-07**: **Video in posts, with optional thumbnail.** The editor toolbar has a Video button
  (camera icon) opening a dialog: upload a video or paste a direct file link, optionally upload or
  link a thumbnail, and set a title. Inserted as `![Title](url#video "thumbnail-url")` on its own
  paragraph (the markdown image title slot carries the thumbnail, so no schema change).
  `PostPreview` renders `#video` images with `components/blog/PostVideo.tsx`: a native `<video>`
  with the thumbnail as `poster` (`preload="none"` when a thumbnail exists, else `metadata`).
  `POST /images` now also accepts MP4, WebM and MOV up to 50MB (`MAX_VIDEO_BYTES`, mirrored in
  `lib/uploadImage.ts`), and `GET /images/:id` answers HTTP Range requests for videos (206) so
  Safari/iOS can play them and every browser can seek. Videos are stored in Postgres like images,
  so watch the Neon storage quota. Styles: `.post_video*` in `post-preview.css`, `.md_modal_thumb`
  in `markdown-editor.css`.
  **Top-of-post media:** the editor's cover box is now "Add media" and takes an image or a video.
  New nullable `Post.coverVideo` column (migration `20261207120000_add_post_cover_video`, applied
  to the Neon DB in `backend/.env` on 2026-12-07; apply to any other DB with `prisma migrate deploy`
  before deploying the backend). When a video is set, `coverImage` is its optional thumbnail
  (poster), so blog cards, `thumbnailUrl` and OG images keep using an image. `CoverImageField`
  takes optional `video` / `onVideoChange` props; `PostForm` preview and `app/blog/[slug]/page.tsx`
  render `PostVideo` when `coverVideo` is set. `extractFirstImageUrl` now skips `#video` embeds and
  tolerates image titles.

- **2026-12-04**: **Copy protection + instant dock labels.** `globals.css`: body text is
  `user-select: none`; exceptions are inputs, code blocks, mailto/tel links, `.copyable` (Contact
  channel values) and `.admin_section`. Deters casual copying only. Dock icons swapped the slow
  native `title` tooltip for `data-label` + a CSS `::after` label that shows on hover/focus with
  no delay (`Nav.tsx`, `nav.css`); `aria-label` keeps them accessible.

- **2026-12-04** — **Resume skill highlights follow one rule.** A mentor noticed the purple chips
  ("what I work with most") didn't match the experience list: Python/Django were in Arrivanza's
  stack but not highlighted, MongoDB was highlighted but only used at Invent. Rule now (comment in
  `lib/resume.ts`): highlight if the current role uses it OR it appears in 3+ role stacks. Added:
  Tailwind CSS, Figma, Python, Django, Vitest, Playwright. Removed: React Native, REST API,
  MongoDB, PostgreSQL. The PDF resume is unchanged.

- **2026-12-04**: **Core skills visible on the first role.** Recruiters scan the top role first and
  saw no sign of the core frontend stack. Role `stack` entries now support `**item**` highlights
  (`app/resume/page.tsx`; `lib/skillExperience.ts` strips the stars before matching). Arrivanza
  stack leads with highlighted ReactJS, NextJS, TypeScript, JavaScript; Mohona Labs leads with
  highlighted React Native. Arrivanza opener "Own the frontend" changed to "Lead frontend engineering".

- **2026-12-03** — **Contact heading copy.** "Let's build your next LLM feature." → "Got an idea? Let's
  talk." (`Contact.tsx`). LLM wording waits until there is a shipped LLM project to back it.

- **2026-12-03** — **Security upgrade: Next 14 → 16, React 18 → 19 (clears all Dependabot alerts).**
  Next 14.2.35 is out of support and carried every Next.js alert (critical RCE in the Image
  Optimizer and on Windows hosts, SSRF, DoS, middleware bypass) plus its nested postcss 8.4.31.
  Versions: `next` 16.5.0 (Turbopack build), `react`/`react-dom` 19.3, `@types/react(-dom)` 19,
  `framer-motion` 7 → 14, `react-vertical-timeline-component` 3.6 → 4.0, `eslint` 8 → 9,
  `eslint-config-next` 14 → 16.5. Code: `app/blog/[slug]/layout.tsx` `generateMetadata` awaits
  the now-async `params`; React 19 ref types (`RefObject<T | null>`) in `PostForm.tsx` and
  `MarkdownEditor.tsx`; `ShareBar.tsx` uses `ReactElement` (no global `JSX` namespace);
  `lib/motion.ts` types transition `type` as `AnimationGeneratorType`. `next.config.mjs` drops
  `images.remotePatterns: '**'`: nothing uses `next/image`, and the wildcard made `/_next/image`
  a public image proxy (the advisories' attack surface). Lint: `next lint` is gone in Next 16, so
  `frontend/eslint.config.mjs` (flat config) + `"lint": "eslint ."`; the new React Compiler hook
  rules report 28 pre-existing errors (setState in effect, refs during render) left for a separate
  pass. Root `package.json` `overrides`: `@graphql-tools/utils` ~12.0.4 (Apollo Server 5.5 pins
  `<12.0.2`, below the prototype-pollution fix) and nodemon's `minimatch` ^11.0.10. Next rewrote
  `tsconfig.json` (`jsx: react-jsx`, `.next/dev/types` include). `npm audit`: 0 vulnerabilities.
  Vercel needs Node ≥ 20.9.

- **2026-12-03** — **Image loading states + centered portfolio card.** `CoverImage` (shimmer +
  spinner until the image loads) now also wraps the post page cover, inline markdown images in
  `PostPreview` and the homepage `LatestWriting` thumbnails; text renders without waiting. Its
  wrapper is now a block `<span>` (valid inside a markdown `<p>`) and it takes `imgClassName`.
  In `Portfolio.tsx`, opening a project (`openProject`) also slides its card to the center, so
  after closing the modal it sits in the middle with its neighbours on each side.
  Dependencies: Apollo Server 4 → 5 (Express middleware now from `@as-integrations/express4`)
  and Swiper 9 → 14 (modules import from `swiper/modules`).

- **2026-12-02** — **Back-to-top button: purple heartbeat.** The bottom-left arrow was black and hard to spot on
  the dark page. It is now a purple glass pill (accent border, tint and glow) with two purple rings that swell out
  and fade, lub-dub, every 1.8s (`styles/sections/nav.css`, `::before`/`::after`). The pulse stops on hover and
  for reduced-motion users.

- **2026-12-01** — **Portfolio game renamed NazTank → Ground & Sky, now under Mohona Labs.** The game has a tank
  and a jet, so the old name no longer fit; it matches the new LinkedIn entry. Project card (id 11) gets the new
  title, "drive a tank or fly a jet" copy and the Mohona Labs badge; the Mohona Labs Experience entry and
  `lib/resume.ts` get a Ground & Sky bullet (resume stack adds Three.js); hero `GamePreview` caption and
  aria-label use the new name. Screenshot file `naztank-1.jpg` kept as is.

- **2026-12-01** — **PDF documents as slides + admin thumbnails.** The editor toolbar has a PDF
  button: the file uploads through `POST /images` (now accepts `application/pdf`, 15MB cap;
  images stay at 5MB) and is inserted as `![Title](url#pdf)` on its own paragraph.
  `PostPreview` renders `#pdf` images with `components/blog/PdfCarousel.tsx`, a LinkedIn-style
  one-page-at-a-time viewer (arrows, page counter, progress bar, swipe, arrow keys) built on
  `pdfjs-dist` 4.10.38 (legacy build, loaded only when the carousel scrolls into view). Its
  worker is copied to `public/pdf.worker.min.mjs` by `scripts/copy-pdf-worker.mjs`
  (predev/prebuild, gitignored) because Next 14's minifier can't bundle it. The backend's
  `thumbnailUrl` skips `#pdf` links. The admin posts list shows each post's `thumbnailUrl`
  beside the title.

- **2026-12-01** — **Monudesk role, matching LinkedIn.** The Monudesk role (company name unchanged, as on LinkedIn) is now
  June 2025 - December 2026, with the 11 LinkedIn lines word for word (MonuBrain AI, German launch,
  Customer Portal, B2B network, drawing builder, integrations, security audit, admin tools, 40%
  redesign, Claude Code workflow). Changed in `lib/constants.ts` (homepage Experience, plain text),
  `lib/resume.ts` (/resume, with `**` highlights, new stack) and `companyName` on the MonuDesk and
  RememberTag cards. `lib/skillExperience.ts` matches by company name, so its 'Monudesk' entries were
  renamed too. The logo stays `monudesk.png`, and the resume PDF in `public/` is not regenerated yet.

- **2026-11-30** — **Latest Writing strip on the home page** (branch `57-latest-writing`, eyebrow "From my blog", "View all posts" button under the cards): new
  `components/sections/LatestWriting.tsx` + `styles/sections/latest-writing.css`, placed right
  after About. Shows the 3 newest live posts (public `posts` query, so drafts/scheduled never
  appear) as glass cards with cover, "New" label for 7 days, date, counts, first tag; links open
  in a new tab. Fails soft (renders nothing if the API is down). `stripMarkdown` moved to
  `lib/blogText.ts` and shared with `/blog`.
- **2026-11-30** — **CORS allows own subdomains** (`backend/src/index.ts`): testing.najrul.com
  couldn't load the blog because Render's `CORS_ORIGIN` only listed najrul.com. One shared
  `corsPolicy` now allows `CORS_ORIGIN` entries plus any `https://*.najrul.com`.
- **2026-11-30** — **Admin writing mode** (branch `56-blog-social`): cover image upload from the PC
  (drag and drop or picker, shared `lib/uploadImage.ts`), local draft autosave so a post survives a
  tab switch or reload (admin tabs also stay mounted now), Published / Scheduled / Drafts sub-tabs
  replacing the wrapping Scheduled badge, Substack-style editor (title, subtitle, body written like
  the article, Post settings panel), and the dock hidden on `/admin`.
- **2026-11-30** — **Comment name optional** (branch `56-blog-social`): visitors skipped the
  required name field, so a blank name now posts as "Guest" (backend fallback in `addComment`,
  `CommentInput.name` nullable). Name and email are remembered in the browser's localStorage
  (`blog_commenter`, try/catch, works without storage).
- **2026-11-30** — **Scheduled blog posts** (branch `56-blog-social`): admin picks Draft, Publish
  now or Schedule (date/time picker); posts go live automatically once `publishedAt` passes, with
  visibility computed at read time (no cron, so Render sleeping is fine). New nullable
  `Post.publishedAt` + migration `20261130130000_scheduled_posts` (additive, backfills published
  posts from `createdAt`; not yet applied). Public dates and ordering use `publishedAt`; admin list
  gets a Scheduled badge and filter.

- **2026-11-30** — **Blog social upgrade** (branch `56-blog-social`): reactions (6 LinkedIn-style),
  comments shown instantly with spam limits, share bar, counts on list cards, admin Comments tab,
  and LinkedIn export import so LinkedIn posts are backed up on the site (LinkedIn's API does not
  allow reading personal posts). Migration applied to Neon 2026-11-30. Dock Blog link opens in a new tab.

- **2026-11-29** — **Visitor testimonials with admin approval** (branch `55-testimonial-submit`).
  "+" button and form on the Testimonials section (name, designation, country, email, optional
  photo + LinkedIn, date set by the system), total count label, approved ones join the rail.
  New `Testimonial` model + migration (applied to Neon 2026-11-29), public submit + photo upload
  with rate limits/honeypot, admin moderation tab, owner email via Resend from the backend. Also:
  dock order now ends Resume, Blog (Blog at the far right).
- **2026-11-30** — **Testimonial "+" button and form switched off** (commented out in
  `Testimonials.tsx`, lines marked `SUBMIT FORM`). Count label, approved entries, backend and the
  admin tab stay; uncomment those lines to turn submissions back on.
- **2026-12-01** — **Link-preview image (Open Graph).** Links to najrul.com shared in Slack,
  LinkedIn and WhatsApp showed an empty image box because the root layout set no `og:image`.
  New `public/og-image.jpg` (1200x630: name, role, stack chips, photo, purple glow).
  `app/layout.tsx` now sets `metadataBase` plus full `openGraph` and `twitter`
  (`summary_large_image`) metadata. `SITE_URL` and `DEFAULT_OG_IMAGE` live in `lib/constants.ts`.
  `blog/[slug]/layout.tsx` imports them and falls back to the default image when a post has no
  cover, because Next.js replaces the parent's `openGraph` instead of merging it. Chat apps cache
  previews: after deploy, re-scrape with LinkedIn Post Inspector.

- **2026-11-29** — **One section width + Portfolio invite card.** New `--container-max: 1120px`
  token; `.container`, `.about_story`, `.portfolio_container`, `.testimonials_layout`,
  `.contact_card` and `.skills_tree` all cap at it, and `SectionWrapper` (Experience) now uses
  `.container` instead of `max-w-7xl` + padding. Sections were 75% wide uncapped (About), 1152px
  (Experience), 1100px (Skills) and 1080px (Contact), so they jumped wide/narrow on scroll.
  Portfolio carousel gets an `InviteCard` slide before the first project ("Your project · Let's
  talk", dashed glass media panel, links to #contact) and opens on the first project
  (`initialSlide={LEAD_SLIDES}`), so the left side is no longer empty; modal browsing offsets
  `slideTo` by `LEAD_SLIDES`.

- **2026-11-29** — **Dock fixes, Resume icon, floating back-to-top.** `nav.css` dock rules were
  on the bare `nav` tag, so the footer's link row (also a `<nav>`) floated as a second pill and
  got the dock's hover glow; blog pagination was hit too. Rules now target `.dock_nav` (class on
  the `motion.nav` in `Nav.tsx`). Footer link row (Resume, Blog, Back to top) removed: Blog was
  already in the dock, and the dock gains a Resume icon (`FiFileText`, opens `/resume` in a new
  tab). New `components/layout/BackToTop.tsx` (mounted in `app/layout.tsx`): round glass arrow
  button fixed bottom-left, fades in after 600px of scroll, smooth-scrolls to top (instant with
  reduced motion).

- **2026-11-29** — **About section rebuilt as a story timeline.** `About.tsx` now has a sticky
  left column (GlassTilt photo, "I love the moment an idea turns into something you can click"
  headline, years/clients/projects line) and a right column of three GlassTilt chapter cards
  from the `CHAPTERS` array (2022 first role; 2023-2025 teams across 5+ countries with the inline
  flags; 2026 "Building for others, and for myself" with Arrivanza and Mohona Labs role rows
  whose logo/title/place/flag are looked up from `experiences` by `company_name`), each with
  tech chips. A track line on the left fills with the
  accent gradient as you scroll (scroll + rAF writes the fill height via a ref, no re-renders).
  The three stat cards and the long paragraph were removed. `about.css` rewritten; stacks to one
  column (no sticky) under 1024px. Picked from 5 HTML design demos (bento, editorial, terminal,
  story, orbit).

- **2026-11-29** — **About + Contact: glass cards and new About copy.** New shared
  `components/ui/GlassTilt.tsx` (exported from `components/ui`) wraps `useTilt` + `.tilt_glare`
  so small cards get the same glass hover as projects/experience/testimonials; base rules live in
  `.glass_tilt` in `globals.css`. Applied to the three About cards, the About photo (5deg) and the
  three Contact cards. Those cards now use the frosted `--gradient-glass` + `--blur-glass` surface
  with a purple hover border; parents get `perspective: 1200px`. About paragraph rewritten in a
  warm first person ("I love the moment an idea turns into something you can click"), so it
  reads as love for the craft rather than a sales pitch, and says I've worked with people
  across 5+ countries, with small inline flags right after that phrase
  (US, Finland, Germany, Denmark, Netherlands; `COUNTRIES` in `About.tsx`, new
  `public/assets/flags/nl.png` matching the existing 40x30 flags). The floating bottom nav dock
  gets the same glass hover (glare + purple border/glow, `useTilt({ maxTilt: 0 })` since
  framer-motion owns its transform).

- **2026-11-29** — **Vercel Web Analytics.** Installed `@vercel/analytics` in `frontend/` and
  mounted `<Analytics />` (from `@vercel/analytics/next`) inside `<body>` in `app/layout.tsx`,
  after `<Providers>`. Counts visitors and page views in the Vercel project's Analytics tab.
  It only reports from deployed builds, so local dev sends nothing. Same change set: PauseRight's
  `demo` link ("Live Demo" button in the project modal) now points at `https://pauseright.app`
  instead of the old Netlify URL.

- **2026-11-28** — **Project modal: browse projects without closing.** `PortfolioModal` takes
  optional `onPrev` / `onNext` (+ titles) and renders `.portfolio_project_nav` arrows on the
  backdrop beside the modal (bottom corners under 1060px). `Portfolio.tsx` wires them in
  carousel order with wrap-around and calls `swiper.slideTo` so the carousel follows. The modal
  stays mounted and resets its gallery/scroll on item change. Image arrows moved off the
  picture into one row with the dots (`.portfolio_gallery_controls`). The two arrow kinds look
  different on purpose: project arrows are `FiArrowLeft/Right` in purple glowing circles, image
  arrows are borderless `FiChevronLeft/Right`.

- **2026-11-28** — **PauseRight: new cover screenshot.** Added
  `public/assets/projects/pauseright-focus.webp` (green Pomodoro focus screen, 1600px) as the
  first image, the previous dark (ocean) shot second; the light shot is no longer shown. Netpulse likewise gets `netpulse-2.webp`
  (settings window, v1.1.0) first, with `netpulse-1.webp` second. Project modal description
  and "How I built it" list widened from 46ch / 60ch to 75ch so the text no longer reads as a
  thin column. New optional `download` field on `PortfolioItem` renders a "Download" button in
  the modal; Netpulse points it at the public v1.1.0 release page (installer
  `NetPulse-Setup-1.1.0.exe`). Modal gallery slides get 1.75rem / 2.25rem vertical padding and
  rounded image corners so tall shots no longer sit flush against the modal's top edge.

- **2026-11-28** — **Project modal: "How I built it" collapsed by default.** `PortfolioModal.tsx`
  now renders the highlights as a native `<details>`; the summary is a pill button with a
  chevron (`portfolio.css`) and the list opens only on click. Applies to every project that has
  highlights (Netpulse, PauseRight, ...).

- **2026-11-28** — **Projects carousel side cards cleaned up.** Swiper `slideShadows` off: its
  square black gradient overlay ignored the cards' rounded border and left hard dark boxes and
  half-hidden border lines. Side cards now dim with a CSS filter on `.tilt_card` (brighten on
  hover/when centred) and the card has a solid background. Coverflow softened from rotate 50 /
  depth 100 to rotate 30 / depth 220 so side cards no longer swing off-screen. The Swiper box
  gets 2rem / 3.5rem vertical padding (cancelled by negative margin) because its
  `overflow: hidden` was cutting the hovered card's top border and glow into straight edges.

- **2026-11-28** — **Skills hover: Redux, Prisma, NoSQL at Monudesk.** New `companies` option in
  `SKILL_MATCH` (`lib/skillExperience.ts`) ties a skill to named roles without editing the resume
  stack/bullets. Redux and Prisma now show a hover (Monudesk); NoSQL adds Monudesk.

- **2026-11-28** — **Dates roll over without a redeploy.** The home page is statically
  prerendered, so anything computed from `new Date()` during render froze at the build date.
  Footer copyright year now renders through `components/sections/CurrentYear.tsx` and Skills
  hover durations (`SkillCard.tsx`) are state recomputed after mount, the same pattern the About
  "X+ Years Working" badge already used. Dropped the `suppressHydrationWarning` that hid the
  stale tooltip text.

- **2026-11-28** — **Glass tilt across sections; Skills root renamed "TECHNOLOGIES".** New shared
  hook `lib/useTilt.ts` (tilt toward cursor + glare position in CSS vars, rAF + refs; optional
  `targetRef` to tilt a different element than the one holding the hover). Tilt per section:
  Skills 12deg, projects 7deg (`PortfolioCard` in `Portfolio.tsx`; the button stays flat and the
  inner `.portfolio_item_image` tilts, because inside the Swiper coverflow a tilting hit target
  dips behind other 3D planes and loses hover in a loop), testimonials quote 5deg (now a framed
  card), experience 4deg (handlers on an inner div, tilt applied to the library content box;
  the timeline logo lifts with a purple halo via `:has()`). Glass glare = `.tilt_glare` in
  `styles/globals.css`. Mouse only; touch and reduced motion get no tilt or glare.
- **2026-11-28** — **Skills tree with 3D tilt cards, smooth See more, round Mohona Labs icon.**
  Skills (`components/sections/Skills.tsx` + new `SkillCard.tsx`, `styles/sections/skills.css`
  rewritten): "MY SKILLS" root, centre trunk, groups alternating left/right with
  connectors; each skill is a logo-over-name card that tilts toward the cursor (max
  12deg, scale 1.05, rAF + refs, no React state per move) with a cursor glare. Touch
  devices get a fade-in instead; reduced motion disables tilt and glare; cards are
  focusable with a visible ring. Data still comes from `lib/constants.ts`; Material UI
  and Django logos now local SVGs. Experience "See more" / "Show less" now animate the
  timeline height (700ms) instead of snapping. `mohonalabs.webp` is now the tile cut
  to a circle (from the 600px brand PNG) so no square corners show in round frames.
  Skill cards show a hover/focus tooltip with time used and companies, derived from
  `lib/resume.ts` roles (stack + bullets, overlapping roles counted once) by the new
  `lib/skillExperience.ts`; skills with no matching role show no tooltip. Partial last
  rows stay left-aligned.
- **2026-11-28** — **Blog loading skeleton.** `app/blog/page.tsx` shows shimmering
  placeholder cards (6 in grid view, 4 in list view) instead of "Loading posts…".
  They reuse `.blog_list` / `.blog_card` so layout matches the real cards; styles
  are the `.skeleton_*` classes in `styles/sections/blog.css` (cover-shimmer, purple
  tint, off under prefers-reduced-motion).
- **2026-11-28** — **Favicon added (line monogram).** Purple gradient N inside a ring on a
  dark disc. Next.js metadata files: `app/icon.svg` (main), `app/favicon.ico`
  (16/32/48 fallback) and `app/apple-icon.png` (180px, square dark background).
  Previously the site had no favicon and tabs showed the default globe.
- **2026-11-28** — **About photo re-cropped.** `public/assets/me.webp` is now a 900x900
  square cut lower in the original (rows 300-1380) so the top of the hair is no
  longer clipped in the square About frame.
- **2026-11-28** — **Floating nav made seamless.** `Nav.tsx` now scrolls to sections
  itself: the highlight switches once to the clicked item and the scroll-spy waits
  until the scroll lands; if a section moves mid-scroll (animations, images) it
  corrects course, so Home no longer stops at About. The spy uses a line 35% down
  the viewport (bottom of page = Contact) and getBoundingClientRect instead of
  offsetTop. Wheel, touch or keys cancel the click scroll.
- **2026-11-28** — **"See more" roles now animate in.** Expanding the Experience
  timeline adds `.experience-expanded` to `<VerticalTimeline>`; `experience.css` fades
  and lifts roles 5+ in (0.5s, 80ms stagger), skipped under prefers-reduced-motion.
- **2026-11-28** — **Mohona Labs logo swapped to the official brand mark.** Replaced
  `public/assets/company/mohonalabs.svg` with `mohonalabs.webp` (from the studio's
  brand kit, d1a-logo-300.png). Updated references in `lib/constants.ts` (Experience
  icon, PauseRight and Netpulse badges) and `lib/resume.ts`.
- **2026-11-28** — **Experience shows 4 roles, then "See more".** The
  timeline was getting long. `Experience.tsx` now renders the first
  `VISIBLE_COUNT` (4) roles and a "See N more roles" / "Show less" button
  (`.experience_more_btn` in `experience.css`). The scroll-reveal observer
  re-runs when the list expands, because new cards start at opacity 0 until
  it reveals them. "Show less" scrolls back to the section heading.
  Verified in headless Edge: 4 cards, 9 after click, all revealed, 4 after collapse.

- **2026-11-28** — **Removed Hospital and ECommerce (Demo) projects.** Both
  old Programming Hero practice projects (ids 5 and 6) were deleted from the
  portfolio list in `lib/constants.ts`, along with their screenshots
  (`public/assets/projects/hospital.webp`, `ecommerce.webp`).

- **2026-11-28** — **Skills updated for job search.** Homepage Skills
  (`lib/constants.ts`): added React Native (Frontend); NestJS, GraphQL,
  PostgreSQL, Prisma, C# / .NET (Backend); Docker (Others); new 4th group
  "AI & Testing" with Claude, Claude Code, GitHub Copilot, Vitest, Playwright.
  Removed Canva, Camtasia and Filmora (they read as non-dev). New logos are
  local SVGs in `public/assets/tech_logos/` (devicon 2.16.0 and simple-icons
  15.0.0; Claude, Copilot and Prisma recoloured for the dark background).
  `/resume` skills: Claude and Claude Code bolded in AI Tooling, new Testing
  group, plus Prisma, C# / .NET, GitHub Actions and Docker.

- **2026-11-28** — **Mohona Labs: Experience entry + PauseRight project.**
  Mohona Labs is my own studio (not a registered company), spelled with a
  space to match mohonalabs.com; Netpulse likewise uses the studio site's
  spelling. New Experience entry "Founder, Mohona Labs" (July 2026 - PRESENT,
  Bangladesh) placed second, under Arrivanza, in both `lib/constants.ts` and
  `lib/resume.ts`. New project card PauseRight (id 13, 3rd, links to
  pauseright.netlify.app) with dark + light screenshots
  (`public/assets/projects/pauseright-*.webp`), placed before Netpulse. Both
  cards show the Mohona Labs badge (`public/assets/company/mohonalabs.svg`,
  the Estuary mark). PauseRight copy only uses features its MARKETING.md marks
  as shipped. Netpulse wording changed from "for MohonaLabs" to "under Mohona
  Labs, my independent software studio", role now starts with "Founder".

- **2026-11-28** — **NetPulse project added, Temperature removed.** New
  third portfolio card (id 12): NetPulse, a Windows 11 taskbar system
  monitor built for MohonaLabs. Screenshot cropped to the app window
  (`public/assets/projects/netpulse-1.webp`). No GitHub or download
  links, because the repo and releases are private. `PortfolioItem` gained
  optional `role` and `highlights`, which `PortfolioModal.tsx` renders as a
  "Role:" line and a "How I built it" list (styles in `portfolio.css`).
  The Temperature project (id 7, last card) and its screenshot were deleted.

- **2026-11-28** — **New profile photo everywhere.** One source selfie now
  supplies every personal photo on the site. About section: `public/assets/me.webp`
  (900x1200 portrait crop, replaces `me.jpg`). Resume header and blog post
  footer: `public/assets/najrul-avatar.webp` (512px square face crop for the
  circular frames, replaces `najrul-official.webp`). Paths updated in
  `About.tsx`, `lib/resume.ts` and `components/blog/PostFooter.tsx`, and the
  old images were deleted.

- **2026-11-17** — **Monudesk role ended + Dennis Rodin testimonial.** Monudesk
  dates changed from "PRESENT" to "June 2025 - November 2026" in
  `lib/constants.ts` (home Experience) and `lib/resume.ts` (/resume). Added
  Dennis Rodin's LinkedIn recommendation as the first entry of
  `testimonialData`. Its avatar (`public/assets/clients/client24.png`) is a
  temporary low-res crop from a screenshot and should be swapped for a proper photo.
  About cards updated: Clients 30+, Projects 70+, and Experience is now computed
  as `currentYear - 2022` (first role, Vector Design, Jan 2022) in `About.tsx`,
  so it increments every January with no manual edit.
  Testimonials: `Testimonial` gained optional `link` and `date`. The LinkedIn
  badge is now a link (per-item `link`, else the profile's recommendations page
  built from `resume.contacts.linkedin`); `date` renders after the title.
  NazTank game: added as the second portfolio card, after MonuDesk (id 11,
  `public/assets/projects/naztank-1.jpg`) and offered in the hero by a "game
  screen" card, `components/sections/GamePreview.tsx` +
  `styles/sections/game-preview.css` (screenshot + play button + "Click to play
  Nazrul's portfolio, just for fun"; left of the intro on desktop, a compact
  strip under the CTA buttons on tablet/phone). An earlier top-of-page pill
  banner was tried and removed. Both read `GAME_PORTFOLIO_URL` from
  `lib/constants.ts`. The hero background was deliberately NOT replaced with the
  game scene (contrast, professional first impression, and WebGL cost).

- **2026-08-22** — **Dependabot alert fixes (lockfile only).** `npm audit fix`
  bumped transitive deps flagged by GitHub: `nanoid` 3.3.12→3.3.18 (via
  postcss), `js-yaml` 4.1.1→4.3.1 (via eslint), `brace-expansion`
  1.1.14/2.1.0/5.0.6→1.1.18/2.1.4/5.0.9 (via minimatch under eslint, glob,
  nodemon, typescript-estree); also body-parser, form-data, multer, qs.
  No source changes; build verified. Remaining `npm audit` items need major
  upgrades (next 14→16, postcss, @apollo/server 4→5, swiper, eslint-config-next)
  and are deliberately left for a separate, tested upgrade.

- **2026-07-07** — **Preloader exit + experience scroll reveal.** (a) The
  preloader "jumped off" instead of fading: `preLoaderAnim` display:none'd the
  overlay on a fixed 4.6s timer measured from navigation start, but the CSS
  fade's clock starts at first paint — whenever paint lagged, JS killed the
  overlay before the fade finished. Now it waits for the `preloader-out`
  `animationend` event (9s timeout kept only as a scroll-unlock safety net;
  also skips cleanly when the overlay is media-query-hidden ≤1024px or the
  fade already ended pre-hydration). (b) Work-experience timeline cards now
  slide in on scroll — odd cards from the left, even from the right — via an
  IntersectionObserver adding `.timeline-card-visible` + transitions in
  `experience.css` (wrapped in `prefers-reduced-motion: no-preference`;
  `overflow-x: clip` on html/body prevents sideways scrollbar). Only the card
  BODY moves: the center-line icon is a sibling (untouched), and the date —
  a DOM child of the sliding box — gets an inverse translate on desktop so it
  stays pinned beside the icon. (c) Restored the hero's scroll-down arrow:
  its legacy `left: 230%` was relative to the old shrink-to-fit
  `.header_info`; after that box became width:100% the arrow sat ~2
  screen-widths off-canvas (same root cause as the earlier `.coffee` fix).
  Now `left: 82% / top: 250%` — bottom-right of the hero, below the coffee
  badge.
- **2026-07-07** — **Blog post footer (traction package).** Below every
  /blog/[slug] post (`components/blog/PostFooter.tsx`): author card (photo,
  blurb, View Portfolio + Let's Talk CTAs), a "Join the discussion on
  LinkedIn" pill when the post has a `sourceUrl` (readers engage on the
  original LinkedIn post — the traction loop), share buttons
  (LinkedIn/X/copy-link), and "Read next" (3 related posts: first-tag matches
  topped up with latest, deduped, current excluded). Plus per-post OpenGraph
  and Twitter-card metadata via `app/blog/[slug]/layout.tsx` generateMetadata
  (server fetch to GraphQL, 5-min revalidate, absolute image URLs, graceful
  fallback when the backend sleeps) — shared blog links now unfurl with
  title/excerpt/cover. Gotchas: the site footer's bare `footer {}` gradient
  leaked into the component (root is a <div> now), and when verifying with
  mocked GraphQL responses, Apollo's normalized cache let the unpatched list
  query overwrite the patched single-post entity — patch every query that
  returns the entity. ⚠ Discovered during testing: `backend/.env`
  DATABASE_URL points at PROD Neon, so local `npm run dev:backend` serves
  production data — mind mutations, and it raises the urgency of the pending
  password rotation (§8).
- **2026-07-07** — **/resume rebuilt as a native styled page** (replaces the
  `<object>` PDF embed): content lives in `lib/resume.ts` (mirrors
  public/Resume.pdf — update both together), rendered by `app/resume/page.tsx`
  with accent-highlighted metrics (`**...**` markers in the data → `.resume_hl`
  <mark>s), skill/stack chips, sticky toolbar (Back + Download PDF, which
  still serves the real file). Fixes mobile too — no PDF plugin needed.
  Gotchas hit: the global list reset strips `ul` discs (restored per-`li`),
  and the bare `header {}` height:68vh landmine leaked into the toolbar
  <header> on ≤600px (height:auto override, same fix as blog). Round headshot
  added at the top (official photo → `/assets/najrul-official.webp`, 512px
  webp 13KB, gradient-accent ring) and each experience entry shows its
  company logo (white chip, reuses `/assets/company/*`, optional `logo`
  field in `lib/resume.ts`).
- **2026-07-06** — **Portfolio cards: company badge.** New optional
  `companyName`/`companyLogo` on `PortfolioItem` — renders a top-left pill on
  the card cover (round white-backed logo + name, same language as the
  "+N more" pill) showing which company the project was built at. Set for
  MonuDesk + RememberTag (Monudesk), Invent (Invent), Soundmade (XIIA), and
  all six practice projects (Programming Hero) — every card is badged.
- **2026-07-06** — **Homepage polish round (user feedback):** (1) section gap
  tightened — global `section { margin-top }` 8rem → 5rem (7rem → 4.5rem
  ≤1024px); the hero-to-About hole also included the sections' pre-animation
  translate offset, but the margin was the fixed part. (2) Nav dock hidden on
  /resume (it floated over the PDF; same early-return as /blog in Nav.tsx).
  (3) Work-experience timeline entries trimmed to 3-5 bullets each
  (`constants.ts` — Monudesk 8→5, XIIA 5→4, NeoTec 5→3, Invent 7→4, Vector
  7→4; all metrics kept; wording is Claude's condensation — user should
  review). (4) Portfolio coverflow got desktop prev/next arrow buttons
  (`.portfolio_carousel_nav`, same look as the modal gallery arrows;
  disabled at the ends via onSlideChange state — Swiper mutates
  isBeginning/isEnd without re-rendering React; hidden ≤720px where swiping
  is natural). Verified via Playwright: arrows advance slides, margin 80px.
- **2026-07-06** — **Resume: view-first instead of force-download.** The
  homepage CTA (`CTA.tsx`, relabeled "View Resume") now opens a new `/resume`
  page in a new tab: slim toolbar (back link, title, Download PDF button) over
  an inline `<object>` PDF viewer filling the viewport; browsers that can't
  embed PDFs (most phones, and headless test browsers) get a centered fallback
  card with the download button. Download filename set to
  `Najrul-Sumon-Resume.pdf`. New `styles/sections/resume.css` (tokens only).
  Note: `public/` holds TWO copies of Resume.pdf (root + assets/) — everything
  points at the root one; the assets/ copy is unused legacy.
- **2026-07-06** — **Preloader redesigned (matrix intro, animates from first
  paint).** The old intro sat FROZEN for 1-2s on cold loads: the GSAP word
  entrance and the react-loader-spinner Dna (styled-components) both waited
  for React hydration, so users saw a static screen that then jumped and
  replayed. New intro is 100% CSS (starts on the first painted frame): brand-
  colored code rain (18 deterministic columns — index-derived glyphs, no
  Math.random, or SSR/client hydration would mismatch), a monospace terminal
  line that types "> Dedicated. Passionate. Inquisitive." via steps() with a
  blinking-caret border, then vaporizes (blur + letter-spacing + drift), then
  the overlay fades (opacity+visibility keyframe with `forwards` = the page
  is usable even if JS never runs). JS (`preLoaderAnim`) now only locks scroll
  and display:none's the overlay at ~4.6s — measured from nav start on first
  load but from mount on client-side returns to Home (else the replay would be
  cut short). react-loader-spinner uninstalled (drops styled-components too).
  prefers-reduced-motion gets a quiet fade version. Verified via Playwright
  VIDEO frames — note for future: page.screenshot() fast-forwards finite CSS
  animations (overlay looks missing in stills); use recordVideo for anything
  animation-timing-related.
- **2026-07-06** — **Contact form: EmailJS → Resend.** Live test caught every
  submission failing with 412 "Gmail_API: Invalid grant" (EmailJS's Gmail OAuth
  grant expired) while the UI pretended success — errors only went to
  console.log and the form reset regardless. New server-side
  `app/api/contact/route.ts` calls Resend's REST API (key in `RESEND_API_KEY`,
  never in the browser; plain-text email; `reply_to` = visitor; honeypot
  anti-spam), `Contact.tsx` POSTs to it with real UI states (disabled
  "Sending..." button, green success + form clear only on success, red failure
  keeps the typed message), `emailjs-com` uninstalled. Needs Resend account +
  env var before it delivers (§8 to-do 1).
- **2026-07-05** — **Contact/social links refreshed:** displayed email fixed
  to nazrul2517@gmail.com (was showing nazrul171992@); WhatsApp number →
  01845393505 (link uses 8801845393505, shown under the card title; also
  fixed a mangled target/rel attribute on the mail link). Instagram + Facebook
  removed from the footer; Instagram removed from the header socials rail
  (LinkedIn + GitHub only). LinkedIn profile URL corrected everywhere to
  /in/najrul1704. Footer Twitter/X link → x.com/MDNazru67844430. Verified
  rendered hrefs via Playwright. (the `* { font-weight: 700 }`
  landmine is DEAD).** animation.css force-bolded every element, and since
  Poppins only loaded weights 300-600 the browser synthesized fake bold on
  top — the whole app (visibly the About section) read heavy and slightly
  off. Removed the rule + a stray Inter @font-face (700, Latin-Ext-only
  unicode-range — could render odd glyphs in a different family). Weights
  now: body 400, h1-h5 500 (globals.css), per-component rules for the rest;
  added real Poppins 700 to the Google Fonts import so genuine bold
  (markdown <strong>, preloader words, header watermark) renders true bold.
  Normalized stragglers: portfolio .tag_css bold→600, preloader 800→700,
  Experience/Header inline 'bold'→600. Verified computed weights + About
  screenshot via Playwright. (Playwright-verified at
  360/390/430px): (1) `overflow-x: hidden` → `clip` on html+body — with
  `hidden`, anchor jumps (nav links / scroll-down arrow) could still PAN the
  viewport sideways toward sections sitting at translateX(±100px) before
  their framer slide-in runs; the page then looked shifted with content cut
  off and the fixed Blogs pill "detached". `clip` forbids horizontal
  scrolling entirely. (2) `.header_info` got `width: 100%` — as an
  abs-positioned box (`left:50%` + translate) it only shrink-wrapped to
  ~half the viewport, so on phones the typed headline + CTA buttons spilled
  off the LEFT edge. (3) `.coffee` badge re-anchored for the full-width box:
  desktop `left: 65%` (same x≈936 @1440 as the live site, verified), mobile
  `right: 1rem` (user wants it on the right side of the screen).
  polish** (all verified with Playwright/Chromium against a prod build):
  (1) In coverflow's preserve-3d space the transparent `swiper-wrapper` is a
  plane at z=0 while off-center slides sit at translateZ −100 behind it, so
  pointer rays stopped at the wrapper and every non-centered card was
  unclickable (z-index can't fix true-3D ordering; verified via
  elementFromPoint). Fix: `#portfolio .swiper-wrapper { pointer-events:
  none }` + `pointer-events: auto` back on slides — swipe still works
  (events bubble to the container), visual stacking unchanged.
  (2) Mobile "Blogs" pill moved to top 2.75rem (below the header tech-logo
  strip it overlapped); verified visible + navigates to /blog at 430px.
  (3) `.blog_section` margin-top 8rem → 2rem on ≤600px (the huge dead space
  above "Back" on /blog and /blog/[slug] in the user's screenshot). (now first in
  the carousel — real products before practice projects): MonuDesk with 3
  dashboard screenshots (order pipeline, conversations inbox, settings;
  user-supplied PNGs → webp), RememberTag with its square "3-step" marketing
  graphic + QR-scan graphic and a composed 1600×900 white-banner card cover
  (square crops badly in the 16:9 card box). Tags/descriptions are drafts —
  see to-do 1. Also fixed: coverflow slide shadows swallowed clicks on
  non-centered cards (`pointer-events: none` on `[class*='swiper-slide-shadow']`).
  Mobile fixes: blog header no longer inherits the home hero's `header
  { height: 68/70vh }` (blog.css `height: auto` override; on phones the
  Back/title/toggle rows were spread across most of the viewport), and a
  fixed top-right "Blogs" pill now shows on the home page at ≤600px (the
  bottom dock is display:none there, leaving no path to /blog; home only —
  admin keeps its own top-right pill).
  Em dashes ("—") removed from ALL user-visible strings per user preference
  (project descriptions, site title, testimonial footer `&mdash;`→`&middot;`,
  blog/admin helper texts) — code comments untouched. MonuDesk tags set to the
  real stack: `#NextJS #NodeJS #ExpressJS #GraphQL #PostgreSQL`.
- **2026-07-05** — **Portfolio: static cards + detail modal (gifs play only
  in the modal).** Cards are minimal and never autoplay: local webp cover +
  title + "View project" hint ("+N more" pill for multi-shot projects);
  description, Github/Demo buttons and the animated preview moved into a new
  `PortfolioModal.tsx` opened on card click. In the modal, the 7 classic
  projects play their ImgBB gif big (per-slide spinner — gifs are MBs; auto
  fallback to the local still if the gif host dies); Soundmade shows a
  5-screenshot scroll-snap gallery (native swipe + arrows/dots/counter).
  Esc/backdrop close, body scroll lock. Assets: legacy numbered screenshots
  renamed descriptively; Product Store + Invent card stills extracted from
  their gifs' first frames (sharp); **new project "Soundmade"** added first —
  music community app, 5 phone shots (PNG→webp ~10× smaller, originals out of
  the repo) + a composed 16:9 three-phone cover (`soundmade-cover.webp`;
  portrait shots cropped horribly in the 16:9 card box). `PortfolioItem`:
  `images: string[]` + optional `cover`/`gif`, `demo` optional (Soundmade has
  no links yet — placeholders, see to-do 1). Product Store gif URL normalized
  `i.ibb.co.com` → `i.ibb.co` (both serve it). Gif pause/canvas code deleted
  from `PortfolioMedia.tsx`; loading-shimmer/error states kept. Unused
  `1.webp` (old fitness-site screenshot matching no current project) left in
  place.
- **2026-07-05** — **Testimonials redesign (reviewer rail):** replaced the
  Swiper card carousel with a two-panel layout — left: vertical scrollable
  rail of reviewers on a "(" arc (active one enlarged with accent ring +
  name/title/star; wheel-scroll via non-passive native listener, click to
  select, endless wrap-around); right: active person's quote in large italic
  with accent quote mark, thin-scrollbar overflow for long reviews, footer
  with name/title + LinkedIn/UpWork/Local badge, fade-in on change. Mobile
  (≤900px): rail turns horizontal, avatars only. Swiper no longer used in
  this section. New tokens `--gradient-glass` + `--blur-glass` in
  `tokens.css` (glass look, reusable).
- **2026-07-05** — **Portfolio section rebuilt** (`PortfolioMedia.tsx`): each
  slide owns its loading state — dark 16:9 shimmer + spinner until THAT gif
  loads, fade-in, and a "Preview unavailable" state for dead gifs (the legacy
  shared loadingGif/loadedCount left spinners on loaded slides and blank
  cards on failures). Pause/play button per gif (canvas-captured first frame —
  browsers can't pause GIFs natively). New optional `description` field on
  PortfolioItem, populated for all 7 projects in plain HR-friendly language,
  shown under the card title. Card content (title/description/buttons/tags)
  centered on one axis via flex column; description explicitly font-weight 300
  (a legacy `* { font-weight: 700 }` rule was bolding it into ugliness).
- **2026-07-05** — Country flags added left of each Work Experience location
  (local PNGs in `public/assets/flags/` — images, not emoji, since Windows
  browsers don't render flag emojis). Fixed 4 broken Skills icons (CSS,
  JavaScript, Netlify, VS Code): their Wikimedia/seeklogo hotlinks had rotted —
  replaced with local devicon SVGs in `public/assets/skills/`.
- **2026-07-05** — Added Monudesk (Germany, June 2025–present) as the newest
  Work Experience entry in `lib/constants.ts`, logo at
  `public/assets/company/monudesk.png`. Timeline dates pulled back in from 150% → 126% of the card width so
  they sit beside the icon like the live-site reference.
- **2026-07-05** — Homepage hero properly centered: `.header_info` was pinned
  by its right edge (`right: 38%` + per-breakpoint patches 23%/7.5%), which
  only looked centered at one width. Replaced with `left: 50% +
  translateX(-50%)` — true center at any viewport; media-query overrides
  removed.
- **2026-07-05** — **Source badge feature:** posts can link back to the
  original social post. New nullable `Post.sourceUrl` column (migration
  `20260705150000`), exposed through GraphQL (`Post.sourceUrl` +
  `PostInput.sourceUrl`), "Original post link" field in the admin form, and a
  `SourceBadge` component that detects the platform from the URL hostname
  (LinkedIn/FB/Instagram/YouTube/X, generic link icon otherwise) — shown as a
  round icon pinned bottom-right on blog cards (a sibling of the card Link, so
  clicking it opens the platform) and inline in the single-post meta row.
- **2026-07-05** — Blog grid polish round 2: grid rows no longer stretch cards
  to the tallest sibling (`align-items: start` — the actual cause of the dead
  space); preview line-clamp hardened with `line-clamp` + max-height fallback
  (tooling can strip `-webkit-box-orient`); filter bar left-aligned and
  modernized — pill-shaped search with magnifier icon + focus ring.
- **2026-07-05** — Polish: intro preloader ("Dedicated, Passionate,
  Inquisitive") is now homepage-only — `PreLoader` returns null unless
  `usePathname() === '/'`, so /blog, /blog/[slug] and /admin never ship the
  overlay markup at all (no intro, no blink; verified in server HTML). It
  replays whenever the user lands on Home. This replaced an earlier
  sessionStorage/pre-paint-script approach that still blinked; blog card meta pinned to the card bottom (`margin-top: auto`)
  so grid-stretched cards don't end in a dead zone below the date; pointer
  cursor on the blog/admin filter dropdowns.
- **2026-07-05** — **Blog upgrade (DB-backed):** `Post.number` column
  (creation-order, backfilled by createdAt, assigned max+1 on create) shown on
  blog cards + admin table; server-side tag/search filtering on `posts` query +
  new `tags` query with a search box + tag dropdown on `/blog`; tag input
  normalized in resolvers (split on commas/spaces, strip `#`) with migration
  repairing legacy rows like `'#A #B #C'`; cover images get a shimmer skeleton
  + spinner + fade-in (`CoverImage.tsx`); tag chips restyled (roomier, bordered,
  CSS-drawn `#`). Migration `20260705120000` must be deployed to Neon.
- **2026-07-05** — **Production migration completed.** Merged staging → main
  (resolved 3 conflicts from a legacy hotfix vs the restructure), repointed
  Vercel Root Directory `_legacy_portfolio` → `frontend`, added
  `NEXT_PUBLIC_GRAPHQL_URL`/`NEXT_PUBLIC_API_URL` env vars, reset the prod
  admin password against Neon. najrul.com now serves the Next.js app with
  working blog + admin. Deployment topology documented in the Overview section.
- **2026-07-04** — **Root cause of all the admin layout weirdness found and
  removed:** `styles/sections/animation.css` had a legacy leftover rule
  `section span { transform: translateX(-100px) }` that silently shifted every
  span inside every section 100px left, site-wide (admin email out of its pill,
  status badges out of their column, login labels out of their card, the status
  filter overlapping the search box). Nothing in the codebase animated it;
  deleted. Verified gone from the CSS served by the dev server.
- **2026-07-04** — Admin header polish: restored the bordered pill around
  email + Sign out (inline-flex so it shrink-wraps tightly), and replaced the
  native select arrow with a custom token-colored chevron, vertically centered
  with proper spacing (`.admin_select_wrap`). Verified via headless-Edge render.
- **2026-07-04** — Admin "Manage Posts" improvements: numbered `#` column
  (hidden in the stacked mobile layout), client-side search (title/slug/tag)
  + status dropdown (All/Published/Drafts) in the toolbar with a "no matching
  posts" empty state, and the email/sign-out pill background removed — plain
  email text + button, fixing the email overflowing the pill's edge.
- **2026-07-04** — Admin "Manage Posts" UI fixes: action buttons were escaping
  the table card (`display:flex` was applied to the `<td>`, breaking table
  layout — moved to an inner `.admin_actions` wrapper), and the email/sign-out
  pill no longer floats fixed in the viewport corner — it now sits inline in
  the page header next to the title.
- **2026-07-04** — Fixed recurring backend `EADDRINUSE`: added
  `backend/scripts/free-port.cjs` as a `predev` hook (auto-kills a stale/duplicate
  backend holding the port, never unrelated apps), friendly `EADDRINUSE` error
  message, and graceful SIGINT/SIGTERM shutdown in `backend/src/index.ts`.
- **2026-07-04** — Created this documentation file and the `/update-docs`
  command; documentation is now updated after every change set.
- **Pre-doc history (from git):** toned down homepage entrance animations
  (`425d576`); blog posts open in new tab at `/blog/:slug` (`6c3649a`); Vercel
  outDir fix (`31266b2`); Linux case-sensitivity import fix (`6d79fb1`);
  monorepo restructure with Next.js frontend + Express/Apollo backend
  (`1dce8a3`); legacy Vite app fully ported then removed.
