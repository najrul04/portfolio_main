// Server-side twin of frontend/lib/utils/slug.ts `generateSlug`.
// WHY duplicated (not imported): frontend and backend are separate packages
// with no shared module. Keep the two in step so imported posts get the same
// slug shape the admin form would produce.
export const generateSlug = (title: string): string => {
   const ascii = title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '') // strip combining diacritics
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-');

   if (!ascii) return `post-${Date.now()}`;
   return ascii;
};

// Returns `base`, or `base-2`, `base-3`... the first one not in `taken`, and
// records the result in `taken` so one batch never hands out a slug twice.
export const uniqueSlug = (base: string, taken: Set<string>): string => {
   // Cap length so long first lines do not produce absurd URLs.
   const trimmed = base.slice(0, 80).replace(/-+$/, '') || 'post';
   let slug = trimmed;
   for (let n = 2; taken.has(slug); n += 1) slug = `${trimmed}-${n}`;
   taken.add(slug);
   return slug;
};
