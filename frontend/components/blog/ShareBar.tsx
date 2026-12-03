'use client';

import { useEffect, useState, type ReactElement } from 'react';
import { FaFacebook, FaLinkedin, FaWhatsapp } from 'react-icons/fa';
import { FaXTwitter } from 'react-icons/fa6';
import { AiOutlineCheck, AiOutlineLink, AiOutlineShareAlt } from 'react-icons/ai';

interface ShareBarProps {
   title: string;
   slug: string;
}

type Target = 'linkedin' | 'x' | 'whatsapp' | 'facebook';

// Plain share-intent URLs: no SDKs, no third-party scripts on the page.
const intentUrl = (target: Target, url: string, title: string): string => {
   const u = encodeURIComponent(url);
   const t = encodeURIComponent(title);
   switch (target) {
      case 'linkedin':
         return `https://www.linkedin.com/sharing/share-offsite/?url=${u}`;
      case 'x':
         return `https://twitter.com/intent/tweet?url=${u}&text=${t}`;
      case 'whatsapp':
         return `https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}`;
      case 'facebook':
         return `https://www.facebook.com/sharer/sharer.php?u=${u}`;
   }
};

const TARGETS: { target: Target; label: string; icon: ReactElement }[] = [
   { target: 'linkedin', label: 'Share on LinkedIn', icon: <FaLinkedin /> },
   { target: 'x', label: 'Share on X', icon: <FaXTwitter /> },
   { target: 'whatsapp', label: 'Share on WhatsApp', icon: <FaWhatsapp /> },
   { target: 'facebook', label: 'Share on Facebook', icon: <FaFacebook /> },
];

const ShareBar = ({ title, slug }: ShareBarProps) => {
   const [copied, setCopied] = useState(false);
   const [canNativeShare, setCanNativeShare] = useState(false);

   // WHY after mount: navigator does not exist during server rendering, and
   // reading it in render would cause a hydration mismatch.
   useEffect(() => {
      setCanNativeShare(typeof navigator.share === 'function');
   }, []);

   const postUrl = () => `${window.location.origin}/blog/${slug}`;

   const openIntent = (target: Target) =>
      window.open(intentUrl(target, postUrl(), title), '_blank', 'noopener,noreferrer');

   const copyLink = async () => {
      try {
         await navigator.clipboard.writeText(postUrl());
         setCopied(true);
         window.setTimeout(() => setCopied(false), 2000);
      } catch {
         // clipboard unavailable (http, old browser): nothing to do
      }
   };

   const nativeShare = async () => {
      try {
         await navigator.share({ title, url: postUrl() });
      } catch {
         // the visitor closed the share sheet: not an error
      }
   };

   return (
      <div className="post_footer_share_btns">
         <span className="post_footer_share_label">Share:</span>
         {TARGETS.map(({ target, label, icon }) => (
            <button
               key={target}
               type="button"
               onClick={() => openIntent(target)}
               aria-label={label}
               title={label}
            >
               {icon}
            </button>
         ))}
         <button type="button" onClick={copyLink} aria-label="Copy link" title="Copy link">
            {copied ? <AiOutlineCheck /> : <AiOutlineLink />}
         </button>
         {canNativeShare && (
            <button type="button" onClick={nativeShare} aria-label="More sharing options" title="More">
               <AiOutlineShareAlt />
            </button>
         )}
         {copied && (
            <span className="post_footer_copied" role="status">
               Copied
            </span>
         )}
      </div>
   );
};

export default ShareBar;
