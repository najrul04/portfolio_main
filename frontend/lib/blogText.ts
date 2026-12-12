// Small text helpers shared by the blog list and the home page's
// "Latest Writing" strip, so both show posts the same way.

// Naive markdown → plain text for the no-image card preview.
// Not perfect (won't handle every edge case), but cheap and good enough
// for a short visible snippet. Heavier parsers belong in the full post view.
export const stripMarkdown = (md: string): string =>
   md
      .replace(/```[\s\S]*?```/g, '')      // fenced code blocks
      .replace(/`[^`]*`/g, '')              // inline code
      .replace(/!\[.*?\]\(.*?\)/g, '')      // images
      .replace(/\[([^\]]*?)\]\([^)]*?\)/g, '$1')  // links → link text
      .replace(/^>\s?/gm, '')               // blockquote markers
      .replace(/^#{1,6}\s+/gm, '')          // heading markers
      .replace(/[*_~]+/g, '')               // bold/italic/strike chars
      .replace(/\s+/g, ' ')                 // collapse whitespace
      .trim();

// Keywords (tags) longer than this end in "..." on cards. WHY: one long tag
// used to stretch its card, so cards in a row ended up different sizes.
export const TAG_MAX_CHARS = 30;

export const truncateText = (text: string, max = TAG_MAX_CHARS): string =>
   text.length > max ? `${text.slice(0, max).trimEnd()}...` : text;
