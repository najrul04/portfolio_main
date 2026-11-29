// Tiny in-memory fixed-window rate limiter (no dependency).
// WHY in-memory: single Render instance, low traffic. Counters reset on
// restart, which is acceptable for spam friction on a personal site. If the
// API ever scales to several instances, move this to a shared store.

interface Bucket {
   count: number;
   resetAt: number;
}

export interface RateLimiter {
   /** Records one hit for `key`. Returns true when the hit is allowed. */
   hit: (key: string) => boolean;
}

export const createRateLimiter = (max: number, windowMs: number): RateLimiter => {
   const buckets = new Map<string, Bucket>();

   // Periodic sweep so the map cannot grow without bound from many IPs.
   const sweep = setInterval(() => {
      const now = Date.now();
      for (const [key, bucket] of buckets) {
         if (bucket.resetAt <= now) buckets.delete(key);
      }
   }, windowMs);
   sweep.unref(); // never keep the process alive just for this timer

   return {
      hit: (key: string) => {
         const now = Date.now();
         const bucket = buckets.get(key);
         if (!bucket || bucket.resetAt <= now) {
            buckets.set(key, { count: 1, resetAt: now + windowMs });
            return true;
         }
         bucket.count += 1;
         return bucket.count <= max;
      },
   };
};

const HOUR = 60 * 60 * 1000;

// Shared limiters for the public testimonial flow.
// Saved submissions: only counted once a row is actually created, so failed
// validation never uses up a real visitor's quota.
export const testimonialSubmitLimiter = createRateLimiter(3, HOUR);
// Every attempt (valid or not). Looser, just to slow down scripted probing.
export const testimonialAttemptLimiter = createRateLimiter(20, HOUR);
export const testimonialPhotoLimiter = createRateLimiter(5, HOUR);

// Blog social limiters (per IP). The admin skips the comment limits.
// Reactions: generous, a reader may toggle a few times, but blocks scripted
// counter inflation.
export const reactionLimiter = createRateLimiter(60, 10 * 60 * 1000);
// New reaction rows, keyed `${ip}:${postId}`. WHY a second, tighter limit:
// visitorId is client-chosen, so a script can rotate ids to add reactions.
// This caps how far one IP can inflate one post's count; switching or
// removing an existing reaction is not counted here.
export const newReactionLimiter = createRateLimiter(10, HOUR);
// Saved comments: counted only once a row is created.
export const commentSubmitLimiter = createRateLimiter(10, HOUR);
// Every comment attempt (valid or not), to slow down probing.
export const commentAttemptLimiter = createRateLimiter(30, HOUR);
