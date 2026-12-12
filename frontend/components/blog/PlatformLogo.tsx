/* eslint-disable @next/next/no-img-element -- uploaded logos are tiny and served by our API */
import { AiOutlineLink } from 'react-icons/ai';
import { builtInLook, type Platform } from '@/lib/platforms';

// The platform's logo: built-in icon for LinkedIn/Newsletter/Substack, the
// uploaded image for platforms added in the admin, a link icon otherwise.
const PlatformLogo = ({ platform, className = '' }: { platform: Platform; className?: string }) => {
   const Icon = builtInLook(platform.key)?.Icon;
   if (Icon) return <Icon aria-hidden className={className} />;
   if (platform.logoUrl) {
      return <img src={platform.logoUrl} alt="" className={`platform_logo_img ${className}`} />;
   }
   return <AiOutlineLink aria-hidden className={className} />;
};

export default PlatformLogo;
