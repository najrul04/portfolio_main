// Sites a blog post can also be published on. The list itself comes from the
// server (`platforms` query) so the admin can add new ones; this file only
// knows how the three built-in ones look.

import type { IconType } from 'react-icons';
import { FaLinkedin, FaRegNewspaper } from 'react-icons/fa';
import { SiSubstack } from 'react-icons/si';

export interface Platform {
   id: string;
   key: string; // URL-safe name, e.g. "linkedin", "medium"
   name: string;
   logoUrl: string | null; // uploaded logo; null for the built-in ones
}

export type PlatformTone = 'linkedin' | 'substack' | 'custom';

interface BuiltIn {
   Icon: IconType;
   tone: PlatformTone;
   short: string; // card badge text when the full name is long
}

// Keys match the rows seeded by the platforms migration.
const BUILT_IN: Record<string, BuiltIn> = {
   linkedin: { Icon: FaLinkedin, tone: 'linkedin', short: 'LinkedIn' },
   // WHY a newspaper, not the LinkedIn logo: the two LinkedIn buttons in the
   // filter must be told apart at a glance.
   'linkedin-newsletter': { Icon: FaRegNewspaper, tone: 'linkedin', short: 'Newsletter' },
   substack: { Icon: SiSubstack, tone: 'substack', short: 'Substack' },
};

export const builtInLook = (key: string): BuiltIn | undefined => BUILT_IN[key];

export const platformTone = (p: Platform): PlatformTone => BUILT_IN[p.key]?.tone ?? 'custom';

export const platformShortName = (p: Platform): string => BUILT_IN[p.key]?.short ?? p.name;

// Best guess from a pasted link, used only to pre-fill the admin picker
// (the picker stays the source of truth). Returns a platform key or null.
export const guessPlatformKey = (url: string): string | null => {
   try {
      const { hostname, pathname } = new URL(url);
      const host = hostname.toLowerCase();
      if (/(^|\.)linkedin\.com$/.test(host)) {
         return /^\/(pulse|newsletters)\//.test(pathname) ? 'linkedin-newsletter' : 'linkedin';
      }
      if (/(^|\.)substack\.com$/.test(host)) return 'substack';
      // A platform added later is matched by its key appearing in the host
      // (e.g. key "medium" for medium.com).
      return host.replace(/^www\./, '').split('.')[0] || null;
   } catch {
      return null; // not a full URL yet (still typing)
   }
};
