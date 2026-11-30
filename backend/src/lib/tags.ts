// Normalizes tag input regardless of how the author typed it: splits every
// element on commas AND whitespace, strips leading '#', drops empties, dedupes.
// WHY here (not just the form): the DB must never store '#A #B' as one tag
// again, no matter which client sends it. The migration
// 20260705120000 repaired historical rows the same way.
// WHY a shared module: the post resolvers and the LinkedIn importer must store
// tags identically.
export const normalizeTags = (tags: string[]): string[] => {
   const clean = tags
      .flatMap((t) => t.split(/[,\s]+/))
      .map((t) => t.replace(/^#+/, '').trim())
      .filter(Boolean);
   return [...new Set(clean)];
};
