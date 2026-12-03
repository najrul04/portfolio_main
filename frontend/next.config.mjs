/** @type {import('next').NextConfig} */
const nextConfig = {
   reactStrictMode: true,
   // Old resume URLs (shared on LinkedIn, job sites, etc.) keep working and land
   // on the file named after me, so a direct download isn't saved as "Resume.pdf".
   async redirects() {
      return [
         { source: '/Resume.pdf', destination: '/MD-Najrul-Islam-Sumon-Resume.pdf', permanent: true },
         { source: '/assets/Resume.pdf', destination: '/MD-Najrul-Islam-Sumon-Resume.pdf', permanent: true },
      ];
   },
   // WHY no `images.remotePatterns`: nothing uses next/image (covers render as
   // plain <img>). The old `hostname: '**'` pattern turned /_next/image into a
   // public proxy for any image on the internet, which is the attack surface of
   // the Image Optimizer RCE/DoS advisories. Add specific hosts back only if
   // next/image is ever adopted.
};

export default nextConfig;
