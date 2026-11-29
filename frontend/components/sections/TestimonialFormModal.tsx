'use client';

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useMutation } from '@apollo/client';
import { AiOutlineClose } from 'react-icons/ai';
import { FiArrowRight } from 'react-icons/fi';
import { SUBMIT_TESTIMONIAL } from '@/lib/graphql/mutations';

interface TestimonialFormModalProps {
   onClose: () => void;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

// WHY these numbers: they mirror the backend limits (testimonial.resolver.ts and
// routes/testimonialPhotos.ts) so visitors get a clear message before a round-trip.
// The backend still enforces all of them; these are only for a friendlier UX.
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const LIMITS = { name: 100, designation: 150, country: 80, email: 200, review: 3000, linkedin: 300 };
const MIN_REVIEW = 20;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Status = 'idle' | 'sending' | 'success' | 'error';

interface SubmitResult {
   submitTestimonial: { ok: boolean };
}

const isLinkedInUrl = (value: string): boolean => {
   try {
      const url = new URL(value);
      return (
         url.protocol === 'https:' &&
         (url.hostname === 'linkedin.com' || url.hostname === 'www.linkedin.com') &&
         url.pathname.length > 1
      );
   } catch {
      return false;
   }
};

const readError = async (res: Response): Promise<string> => {
   try {
      const body: unknown = await res.json();
      if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') {
         return body.error;
      }
   } catch {
      // non-JSON body; fall through to the generic message
   }
   return 'Photo upload failed. Please try again.';
};

// Upload the optional photo first; the backend returns an id that the
// submitTestimonial mutation then attaches. No auth header: this route is public.
const uploadPhoto = async (file: File): Promise<string> => {
   const formData = new FormData();
   formData.append('photo', file);
   const res = await fetch(`${API_BASE}/testimonial-photos`, { method: 'POST', body: formData });
   if (!res.ok) throw new Error(await readError(res));
   const body: unknown = await res.json();
   if (body && typeof body === 'object' && 'id' in body && typeof body.id === 'string') {
      return body.id;
   }
   throw new Error('Photo upload failed. Please try again.');
};

// Visitor testimonial form in a modal. Same backdrop/close pattern as
// PortfolioModal, and the Contact form's field styles (.contact_form) so the
// two forms on the home page look like one system.
const TestimonialFormModal = ({ onClose }: TestimonialFormModalProps) => {
   const [status, setStatus] = useState<Status>('idle');
   const [errorMessage, setErrorMessage] = useState('');
   const [photo, setPhoto] = useState<File | null>(null);
   const [photoPreview, setPhotoPreview] = useState<string | null>(null);
   const [photoError, setPhotoError] = useState('');
   const formRef = useRef<HTMLFormElement>(null);
   const modalRef = useRef<HTMLDivElement>(null);
   const photoInputRef = useRef<HTMLInputElement>(null);
   // The id of the photo already uploaded for the selected File. WHY: a submit
   // that fails server-side (validation, rate limit) must not upload the same
   // photo again on retry, which would leave orphan rows and use upload quota.
   const uploadedPhotoRef = useRef<{ file: File; id: string } | null>(null);
   const [submitTestimonial] = useMutation<SubmitResult>(SUBMIT_TESTIMONIAL);

   // Esc closes, Tab stays inside the dialog, page scroll is locked, and the
   // first field gets focus. The opener restores focus to the "+" button.
   useEffect(() => {
      const onKey = (e: KeyboardEvent) => {
         if (e.key === 'Escape') {
            onClose();
            return;
         }
         if (e.key !== 'Tab' || !modalRef.current) return;
         const focusables = modalRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([tabindex="-1"]):not([disabled]), textarea, a[href]',
         );
         if (focusables.length === 0) return;
         const first = focusables[0];
         const last = focusables[focusables.length - 1];
         if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
         } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
         }
      };
      window.addEventListener('keydown', onKey);
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      modalRef.current?.querySelector<HTMLInputElement>('input[name="name"]')?.focus();
      return () => {
         window.removeEventListener('keydown', onKey);
         document.body.style.overflow = prevOverflow;
      };
   }, [onClose]);

   // Free the preview's object URL when it changes or the modal closes.
   useEffect(() => {
      return () => {
         if (photoPreview) URL.revokeObjectURL(photoPreview);
      };
   }, [photoPreview]);

   const clearPhoto = () => {
      uploadedPhotoRef.current = null;
      setPhoto(null);
      setPhotoPreview(null);
      if (photoInputRef.current) photoInputRef.current.value = '';
   };

   const onPhotoChange = (e: ChangeEvent<HTMLInputElement>) => {
      uploadedPhotoRef.current = null;
      setPhotoError('');
      const file = e.target.files?.[0];
      if (!file) {
         clearPhoto();
         return;
      }
      if (!ALLOWED_PHOTO_TYPES.includes(file.type)) {
         clearPhoto();
         setPhotoError('Only JPEG, PNG or WebP images are allowed.');
         return;
      }
      if (file.size > MAX_PHOTO_BYTES) {
         clearPhoto();
         setPhotoError('Photo must be 2MB or smaller.');
         return;
      }
      setPhoto(file);
      setPhotoPreview(URL.createObjectURL(file));
   };

   const fail = (message: string) => {
      setErrorMessage(message);
      setStatus('error');
   };

   const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!formRef.current) return;
      const data = new FormData(formRef.current);
      const field = (key: string) => String(data.get(key) ?? '').trim();

      const name = field('name');
      const designation = field('designation');
      const country = field('country');
      const email = field('email');
      const review = field('review');
      const linkedinUrl = field('linkedinUrl');
      const website = field('website');

      if (!name || !designation || !country || !email || !review) {
         return fail('Please fill in all required fields.');
      }
      if (!EMAIL_RE.test(email)) return fail('Please enter a valid email address.');
      if (review.length < MIN_REVIEW) {
         return fail(`Your testimonial needs at least ${MIN_REVIEW} characters.`);
      }
      if (linkedinUrl && !isLinkedInUrl(linkedinUrl)) {
         return fail('LinkedIn URL must start with https://www.linkedin.com/');
      }

      setStatus('sending');
      setErrorMessage('');
      try {
         let photoId: string | undefined;
         if (photo) {
            const cached = uploadedPhotoRef.current;
            if (cached && cached.file === photo) {
               photoId = cached.id;
            } else {
               photoId = await uploadPhoto(photo);
               uploadedPhotoRef.current = { file: photo, id: photoId };
            }
         }
         // WHY check result.errors: the Apollo client uses errorPolicy 'all',
         // so GraphQL errors (validation, rate limit) resolve instead of throwing.
         const result = await submitTestimonial({
            variables: {
               input: {
                  name,
                  designation,
                  country,
                  email,
                  review,
                  linkedinUrl: linkedinUrl || null,
                  photoId: photoId ?? null,
                  website: website || null,
               },
            },
         });
         if (result.errors?.length) {
            const message = result.errors[0].message;
            // The server refused this photo id (e.g. cleaned up): upload fresh next time.
            if (message.startsWith('Photo is not valid')) uploadedPhotoRef.current = null;
            return fail(message);
         }
         if (!result.data?.submitTestimonial.ok) return fail('Something went wrong. Please try again.');
         setStatus('success');
         formRef.current?.reset();
         clearPhoto();
      } catch (err) {
         fail(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
      }
   };

   return (
      // WHY no backdrop-click close (unlike PortfolioModal): a stray click
      // outside the card would throw away a half-written testimonial. The X
      // button and Esc still close it.
      <div
         className="portfolio_modal_backdrop"
         role="dialog"
         aria-modal="true"
         aria-labelledby="testimonial-form-title"
      >
         <div
            className="portfolio_modal testimonial_modal"
            ref={modalRef}
         >
            <button
               type="button"
               className="portfolio_modal_close"
               onClick={onClose}
               aria-label="Close testimonial form"
            >
               <AiOutlineClose />
            </button>

            <div className="testimonial_modal_head">
               <h3 id="testimonial-form-title">Write a testimonial</h3>
               <p className="text-light">
                  Worked with me? Share your experience. It will appear here after review.
               </p>
            </div>

            {status === 'success' ? (
               <div className="testimonial_modal_done">
                  <p className="contact_status contact_status_success" role="status">
                     Thanks! Your testimonial will appear after review.
                  </p>
                  <button type="button" className="btn btn-primary" onClick={onClose}>
                     Close
                  </button>
               </div>
            ) : (
               <form
                  ref={formRef}
                  onSubmit={handleSubmit}
                  className="contact_form testimonial_form"
                  noValidate
               >
                  <div className="testimonial_form_row">
                     <div className="contact_field">
                        <label htmlFor="tf-name">Name</label>
                        <input
                           id="tf-name"
                           type="text"
                           name="name"
                           maxLength={LIMITS.name}
                           autoComplete="name"
                           required
                        />
                     </div>
                     <div className="contact_field">
                        <label htmlFor="tf-designation">Designation</label>
                        <input
                           id="tf-designation"
                           type="text"
                           name="designation"
                           placeholder="e.g. Product Manager at Acme"
                           maxLength={LIMITS.designation}
                           autoComplete="organization-title"
                           required
                        />
                     </div>
                  </div>

                  <div className="testimonial_form_row">
                     <div className="contact_field">
                        <label htmlFor="tf-country">Country</label>
                        <input
                           id="tf-country"
                           type="text"
                           name="country"
                           maxLength={LIMITS.country}
                           autoComplete="country-name"
                           required
                        />
                     </div>
                     <div className="contact_field">
                        <label htmlFor="tf-email">Email (never shown publicly)</label>
                        <input
                           id="tf-email"
                           type="email"
                           name="email"
                           maxLength={LIMITS.email}
                           autoComplete="email"
                           required
                        />
                     </div>
                  </div>

                  <div className="contact_field">
                     <label htmlFor="tf-linkedin">LinkedIn profile (optional)</label>
                     <input
                        id="tf-linkedin"
                        type="url"
                        name="linkedinUrl"
                        placeholder="https://www.linkedin.com/in/your-name"
                        maxLength={LIMITS.linkedin}
                     />
                  </div>

                  {/* Honeypot: real visitors never see or fill this. */}
                  <input
                     type="text"
                     name="website"
                     tabIndex={-1}
                     autoComplete="off"
                     aria-hidden="true"
                     className="contact_honeypot"
                  />

                  <div className="contact_field">
                     <label htmlFor="tf-review">Your testimonial</label>
                     <textarea
                        id="tf-review"
                        name="review"
                        rows={6}
                        minLength={MIN_REVIEW}
                        maxLength={LIMITS.review}
                        required
                     />
                  </div>

                  <div className="contact_field">
                     <label htmlFor="tf-photo">Photo (optional, JPEG, PNG or WebP, up to 2MB)</label>
                     <div className="testimonial_photo_row">
                        {photoPreview && (
                           <img src={photoPreview} alt="Selected photo preview" className="testimonial_photo_preview" />
                        )}
                        <input
                           id="tf-photo"
                           ref={photoInputRef}
                           type="file"
                           name="photo"
                           accept="image/jpeg,image/png,image/webp"
                           onChange={onPhotoChange}
                        />
                        {photo && (
                           <button type="button" className="btn testimonial_photo_remove" onClick={clearPhoto}>
                              Remove
                           </button>
                        )}
                     </div>
                     {photoError && (
                        <p className="contact_status contact_status_error testimonial_photo_error" role="alert">
                           {photoError}
                        </p>
                     )}
                  </div>

                  <button type="submit" className="btn btn-primary" disabled={status === 'sending'}>
                     {status === 'sending' ? 'Sending...' : 'Submit testimonial'} <FiArrowRight />
                  </button>

                  {status === 'error' && (
                     <p className="contact_status contact_status_error" role="alert">
                        {errorMessage}
                     </p>
                  )}
               </form>
            )}
         </div>
      </div>
   );
};

export default TestimonialFormModal;
