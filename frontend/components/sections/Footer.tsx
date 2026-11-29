import type { ReactNode } from 'react';
import { FaGithub, FaLinkedinIn, FaYoutube } from 'react-icons/fa';
import { FaXTwitter } from 'react-icons/fa6';
import { FiFileText } from 'react-icons/fi';
import { personal_links } from '@/lib/constants';
import CurrentYear from '@/components/sections/CurrentYear';
import { GlassTilt } from '@/components/ui';

// YouTube intro video comes from the shared personal_links data (one place to
// change the URL). Upwork stays in that list but is no longer shown here: the
// footer targets full-time remote roles, and Upwork reads as freelance.
const youtube = personal_links.find((l) => l.name === 'YouTube');

interface SocialLink {
   label: string;
   href: string;
   icon: ReactNode;
   external: boolean;
}

const SOCIALS: SocialLink[] = [
   {
      label: 'LinkedIn',
      href: 'https://www.linkedin.com/in/najrul1704/',
      icon: <FaLinkedinIn />,
      external: true,
   },
   { label: 'GitHub', href: 'https://github.com/najrul04', icon: <FaGithub />, external: true },
   { label: 'X', href: 'https://x.com/MDNazru67844430', icon: <FaXTwitter />, external: true },
   { label: 'Blog', href: '/blog', icon: <FiFileText />, external: false },
   ...(youtube
      ? [{ label: youtube.text, href: youtube.url, icon: <FaYoutube />, external: true }]
      : []),
];

// Two-row footer: name, headline and status with the socials on top; copyright
// underneath. No link row: the floating dock covers sections, Blog and Resume,
// and the floating BackToTop button replaces the old "Back to top" link.
const Footer = () => {
   return (
      <footer>
         <div className="footer_top">
            <div className="footer_brand">
               <a href="#" className="footer_logo">
                  MD Najrul Islam Sumon
               </a>
               <p className="footer_tagline">Full-stack engineer building LLM features.</p>
               <span className="footer_status">Open to remote roles</span>
            </div>

            <div className="footer_socials">
               {/* Same glass tilt + glare as the About/Experience cards. */}
               {SOCIALS.map((s) => (
                  <GlassTilt key={s.label} className="footer_social" maxTilt={12} scale={1.08}>
                     <a
                        href={s.href}
                        title={s.label}
                        aria-label={s.label}
                        {...(s.external ? { target: '_blank', rel: 'noreferrer' } : {})}
                     >
                        {s.icon}
                     </a>
                  </GlassTilt>
               ))}
            </div>
         </div>

         <div className="footer_bottom">
            <small>
               &copy; <CurrentYear /> MD Najrul Islam Sumon
            </small>
         </div>
      </footer>
   );
};

export default Footer;
