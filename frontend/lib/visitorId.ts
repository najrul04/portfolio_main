// Anonymous visitor id for blog reactions: a random UUID kept in this
// browser's localStorage. It identifies nobody, it only lets the backend keep
// one reaction per browser per post.

const VISITOR_ID_KEY = 'blog_visitor_id';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// WHY a fallback: crypto.randomUUID only exists in secure contexts (https or
// localhost), so a LAN dev URL like http://192.168.x.x would otherwise break.
// getRandomValues works everywhere and gives the same v4 format.
const randomUuid = (): string => {
   if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
   const bytes = crypto.getRandomValues(new Uint8Array(16));
   bytes[6] = (bytes[6] & 0x0f) | 0x40;
   bytes[8] = (bytes[8] & 0x3f) | 0x80;
   const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
   return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

// In-memory copy so a browser with blocked storage still keeps one id for
// the whole page session.
let memoryId: string | null = null;

// Browser only. Returns the stored id, creating one on first use.
export const getVisitorId = (): string => {
   if (memoryId) return memoryId;
   try {
      const stored = window.localStorage.getItem(VISITOR_ID_KEY);
      if (stored && UUID_RE.test(stored)) {
         memoryId = stored;
         return stored;
      }
   } catch {
      // storage blocked (private mode, disabled cookies): fall through
   }
   const id = randomUuid();
   memoryId = id;
   try {
      window.localStorage.setItem(VISITOR_ID_KEY, id);
   } catch {
      // storage blocked: the id lives for this page session only
   }
   return id;
};
