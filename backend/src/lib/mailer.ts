// Owner notification email via the Resend REST API (plain fetch, no SDK),
// the same sender the frontend contact form uses (frontend/app/api/contact).
// WHY in the backend (not a Next route): the email must only fire for a
// submission that was really validated and saved. A separate public
// "notify" route could be hit directly to spam the owner's inbox.

const RESEND_ENDPOINT = 'https://api.resend.com/emails';

// Same env names and defaults as the contact route so one set of values works
// on both Vercel and Render.
const FROM = process.env.CONTACT_FROM_EMAIL ?? 'Portfolio Contact <onboarding@resend.dev>';
const TO = process.env.CONTACT_TO_EMAIL ?? 'nazrul2517@gmail.com';
const ADMIN_PANEL_URL = process.env.ADMIN_PANEL_URL ?? 'https://najrul.com/admin';

export interface NewTestimonialEmail {
   name: string;
   designation: string;
   country: string;
   email: string;
   review: string;
   linkedinUrl: string | null;
   hasPhoto: boolean;
}

/**
 * Sends the "new testimonial" email. Never throws: a mail failure must not
 * fail the submission, which is already saved by the time this runs.
 */
export const sendNewTestimonialEmail = async (t: NewTestimonialEmail): Promise<void> => {
   const apiKey = process.env.RESEND_API_KEY;
   if (!apiKey) {
      console.warn('RESEND_API_KEY is not set; skipping testimonial notification email');
      return;
   }

   try {
      const res = await fetch(RESEND_ENDPOINT, {
         method: 'POST',
         headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
         },
         body: JSON.stringify({
            from: FROM,
            to: [TO],
            reply_to: t.email,
            subject: `New testimonial from ${t.name} (pending review)`,
            // WHY plain text: visitor input goes straight into the email, so no
            // markup means no injection surface.
            text: [
               `Name: ${t.name}`,
               `Designation: ${t.designation}`,
               `Country: ${t.country}`,
               `Email: ${t.email}`,
               `LinkedIn: ${t.linkedinUrl ?? 'not given'}`,
               `Photo: ${t.hasPhoto ? 'yes' : 'no'}`,
               '',
               t.review,
               '',
               `Approve or reject it in the admin panel: ${ADMIN_PANEL_URL}`,
            ].join('\n'),
         }),
         signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
         const detail = await res.text().catch(() => '');
         console.error(`Resend error ${res.status}: ${detail}`);
      }
   } catch (err) {
      console.error('Failed to send testimonial notification email:', err);
   }
};
