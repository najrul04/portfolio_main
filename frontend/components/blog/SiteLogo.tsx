/* eslint-disable @next/next/no-img-element -- tiny local SVG, no optimisation needed */

// The site's own logo (app/icon.svg, served by Next at /icon.svg). Used for
// "Only here" in the platform pickers, so blog-only posts look as intentional
// as LinkedIn or Substack ones.
const SiteLogo = ({ className = '' }: { className?: string }) => (
   <img src="/icon.svg" alt="" aria-hidden className={`site_logo ${className}`.trim()} />
);

export default SiteLogo;
