import PlatformLogo from './PlatformLogo';
import { platformShortName, platformTone, type Platform } from '@/lib/platforms';

interface PlatformBadgeProps {
   platform: Platform;
   // Link to the post on that platform. Optional: the badge still shows
   // (without linking) until the link is added in the admin.
   url?: string | null;
   className?: string;
}

// Small "[logo] LinkedIn" pill on blog cards and the post page. Rendered
// OUTSIDE the card's <Link>, since anchors must never nest.
const PlatformBadge = ({ platform, url, className = '' }: PlatformBadgeProps) => {
   const classes = `platform_badge platform_badge--${platformTone(platform)} ${className}`.trim();
   const content = (
      <>
         <PlatformLogo platform={platform} />
         <span className="platform_badge_label">{platformShortName(platform)}</span>
      </>
   );

   return url ? (
      <a
         className={classes}
         href={url}
         target="_blank"
         rel="noopener noreferrer"
         title={`Read on ${platform.name}`}
         aria-label={`Read this post on ${platform.name}`}
      >
         {content}
      </a>
   ) : (
      <span className={classes} title={`Also on ${platform.name}`}>
         {content}
      </span>
   );
};

export default PlatformBadge;
