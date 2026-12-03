import type { Metadata } from 'next';
import { DEFAULT_OG_IMAGE, SITE_URL } from '@/lib/constants';

// Server-side metadata for each post: without this, a blog link shared on
// LinkedIn/X/WhatsApp shows as a bare URL. The page itself is a client
// component (Apollo), so the OG fetch happens here with a plain POST to the
// GraphQL endpoint — no Apollo on the server.

const GRAPHQL_URL = process.env.NEXT_PUBLIC_GRAPHQL_URL ?? 'http://localhost:4000/graphql';

interface OgPost {
   title: string;
   excerpt: string | null;
   coverImage: string | null;
}

const fetchPostMeta = async (slug: string): Promise<OgPost | null> => {
   try {
      const res = await fetch(GRAPHQL_URL, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({
            query: `query OgPost($slug: String!) { post(slug: $slug) { title excerpt coverImage } }`,
            variables: { slug },
         }),
         // WHY revalidate: the backend free tier sleeps; caching metadata for
         // 5 minutes keeps crawlers fast and spares the backend.
         next: { revalidate: 300 },
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: { post?: OgPost | null } };
      return json.data?.post ?? null;
   } catch {
      // Backend asleep/unreachable: fall back to generic metadata rather
      // than failing the page.
      return null;
   }
};

// OG images must be absolute URLs; cover images may be stored relative to
// the backend's REST image route.
const absoluteImage = (src: string | null): string | null => {
   if (!src) return null;
   if (src.startsWith('http')) return src;
   const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? '';
   return apiUrl ? `${apiUrl}${src.startsWith('/') ? '' : '/'}${src}` : null;
};

export async function generateMetadata({
   params,
}: {
   params: Promise<{ slug: string }>;
}): Promise<Metadata> {
   // WHY: since Next 15 route params are async; Next 16 removed the sync fallback.
   const { slug } = await params;
   const post = await fetchPostMeta(slug);
   const title = post?.title ?? 'Blog | MD Najrul Islam Sumon';
   const description =
      post?.excerpt ?? 'Posts on full-stack development by MD Najrul Islam Sumon.';
   const image = absoluteImage(post?.coverImage ?? null);

   return {
      title: post ? `${post.title} | MD Najrul Islam Sumon` : title,
      description,
      openGraph: {
         type: 'article',
         url: `${SITE_URL}/blog/${slug}`,
         title,
         description,
         siteName: 'MD Najrul Islam Sumon | Portfolio',
         // Posts without a cover use the site-wide preview image.
         images: [image ? { url: image } : DEFAULT_OG_IMAGE],
      },
      twitter: {
         card: 'summary_large_image',
         title,
         description,
         images: [image ?? DEFAULT_OG_IMAGE.url],
      },
   };
}

export default function BlogPostLayout({ children }: { children: React.ReactNode }) {
   return children;
}
