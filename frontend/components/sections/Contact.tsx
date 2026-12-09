'use client';

import AOS from 'aos';
import 'aos/dist/aos.css'; // You can also use <link> for styles
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { BsWhatsapp } from 'react-icons/bs';
import { FaLinkedinIn } from 'react-icons/fa';
import { FiArrowRight, FiCalendar } from 'react-icons/fi';
import { GrMail } from 'react-icons/gr';
import { useInView } from 'react-intersection-observer';
import { GlassTilt } from '@/components/ui';

const EMAIL = 'nazrul2517@gmail.com';

// Google Calendar booking page for a 20-minute intro call. Empty = the
// "Intro call" row is hidden.
const BOOKING_URL = 'https://calendar.app.google/qyfUBkS9dKJc3aaW6';

interface Channel {
   label: string;
   value: string;
   href: string;
   icon: ReactNode;
   external: boolean;
}

// Direct contact options in the card's side panel (Messenger dropped).
const CHANNELS: Channel[] = [
   { label: 'Email', value: EMAIL, href: `mailto:${EMAIL}`, icon: <GrMail />, external: false },
   {
      label: 'LinkedIn',
      value: 'in/najrul1704',
      href: 'https://www.linkedin.com/in/najrul1704/',
      icon: <FaLinkedinIn />,
      external: true,
   },
   ...(BOOKING_URL
      ? [
           {
              label: 'Intro call',
              value: 'Book 20 minutes',
              href: BOOKING_URL,
              icon: <FiCalendar />,
              external: true,
           },
        ]
      : []),
   {
      label: 'WhatsApp',
      value: '+880 1845-393505',
      href: 'https://api.whatsapp.com/send?phone=8801845393505',
      icon: <BsWhatsapp />,
      external: true,
   },
];

// One card: a purple-tinted side panel (pitch + contact options) and the form
// side by side, so the section reads as one object instead of two columns.
const Contact = () => {
   useEffect(() => {
      AOS.init({
         duration: 1200,
      });
   }, []);

   const { ref } = useInView({
      threshold: 0.2,
   });

   const form = useRef<HTMLFormElement>(null);
   const [status, setStatus] = useState<'idle' | 'sending' | 'success' | 'error'>('idle');

   const sendEmail = async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();

      if (!form.current || status === 'sending') return;

      setStatus('sending');

      const data = new FormData(form.current);

      try {
         const res = await fetch('/api/contact', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
               name: data.get('name'),
               email: data.get('email'),
               message: data.get('message'),
               company: data.get('company'),
            }),
         });

         if (!res.ok) throw new Error(`Contact API responded ${res.status}`);

         setStatus('success');
         // WHY: reset only on success so a failed message isn't wiped out
         form.current?.reset();
      } catch (error) {
         console.error('Contact form send failed:', error);
         setStatus('error');
      }
   };

   return (
      <section ref={ref} id="contact">
         <h5>Get In Touch</h5>
         <h2>Contact Me</h2>

         {/* AOS animates the outer stage and the tilt moves the inner card, so the
             two transforms never fight. Gentle tilt: the card holds a form. */}
         <div data-aos="zoom-out" className="contact_stage">
            <GlassTilt className="container contact_card" maxTilt={3} scale={1.01}>
               <div className="contact_side">
                  <span className="contact_availability">Open to remote roles</span>
                  <h3>Got an idea? Let&apos;s talk.</h3>
                  <p>
                     Based in Bangladesh, working remotely with teams across Europe. Send a message or
                     reach me directly.
                  </p>
   
                  <div className="contact_channels">
                     {CHANNELS.map((c) => (
                        <a
                           key={c.label}
                           href={c.href}
                           className="contact_channel"
                           {...(c.external ? { target: '_blank', rel: 'noreferrer' } : {})}
                        >
                           <span className="contact_channel_icon">{c.icon}</span>
                           <span className="contact_channel_text">
                              <small>{c.label}</small>
                              <span className="copyable">{c.value}</span>
                           </span>
                        </a>
                     ))}
                  </div>
               </div>
   
               <form ref={form} onSubmit={sendEmail} className="contact_form">
                  <div className="contact_field">
                     <label htmlFor="contact-name">Name</label>
                     <input id="contact-name" type="text" name="name" placeholder="Jane Doe" required />
                  </div>
                  <div className="contact_field">
                     <label htmlFor="contact-email">Work email</label>
                     <input
                        id="contact-email"
                        type="email"
                        name="email"
                        placeholder="jane@company.com"
                        required
                     />
                  </div>
                  {/* WHY: honeypot — hidden from humans, bots fill it and get silently dropped */}
                  <input
                     type="text"
                     name="company"
                     tabIndex={-1}
                     autoComplete="off"
                     aria-hidden="true"
                     className="contact_honeypot"
                  />
                  <div className="contact_field">
                     <label htmlFor="contact-message">Message</label>
                     <textarea
                        id="contact-message"
                        name="message"
                        rows={6}
                        placeholder="The role, the team, and what you're building."
                        required
                     ></textarea>
                  </div>
                  <div>
                     <button type="submit" className="btn btn-primary" disabled={status === 'sending'}>
                        {status === 'sending' ? 'Sending...' : 'Send message'} <FiArrowRight />
                     </button>
                  </div>
                  {status === 'success' && (
                     <p className="contact_status contact_status_success" role="status">
                        Message sent. Thank you, I will get back to you soon.
                     </p>
                  )}
                  {status === 'error' && (
                     <p className="contact_status contact_status_error" role="status">
                        Something went wrong and your message was not sent. Please email me directly
                        at {EMAIL}.
                     </p>
                  )}
               </form>
            </GlassTilt>
         </div>
      </section>
   );
};

export default Contact;
