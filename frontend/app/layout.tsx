import type { Metadata } from 'next';
import { Analytics } from '@vercel/analytics/next';
import '../styles/globals.css';
import { Providers } from './providers';
import Nav from '@/components/layout/Nav';
import PreLoader from '@/components/layout/PreLoader';
import BackToTop from '@/components/layout/BackToTop';
import { DEFAULT_OG_IMAGE, SITE_URL } from '@/lib/constants';

const SITE_TITLE = 'MD Najrul Islam Sumon | Portfolio';
const SITE_DESCRIPTION = 'Full-stack developer portfolio and blog';

// Site-wide metadata. Page-specific metadata overrides at the page level.
// metadataBase turns relative image URLs (the OG image) into the absolute
// ones that link-preview crawlers need.
export const metadata: Metadata = {
   metadataBase: new URL(SITE_URL),
   title: SITE_TITLE,
   description: SITE_DESCRIPTION,
   openGraph: {
      type: 'website',
      url: '/',
      siteName: SITE_TITLE,
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      images: [DEFAULT_OG_IMAGE],
   },
   twitter: {
      card: 'summary_large_image',
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      images: [DEFAULT_OG_IMAGE.url],
   },
};

// Root layout wraps every page in the client Providers (Apollo + Auth) and the
// global chrome (PreLoader intro + the floating Nav dock), exactly like the old
// App.jsx rendered <PreLoader /> and <Nav /> outside the routed content.
export default function RootLayout({ children }: { children: React.ReactNode }) {
   return (
      <html lang="en">
         <body>
            <Providers>
               <PreLoader />
               <Nav />
               <BackToTop />
               {children}
            </Providers>
            <Analytics />
         </body>
      </html>
   );
}
