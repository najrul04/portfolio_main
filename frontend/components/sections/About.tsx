'use client';

import { useEffect, useRef, useState } from 'react';
import AOS from 'aos';
import 'aos/dist/aos.css'; // You can also use <link> for styles
import { GlassTilt } from '@/components/ui';
import { experiences } from '@/lib/constants';

const Me = '/assets/me.webp';

// First professional role (Vector Design US, January 2022). Years of experience
// are derived from this so the "X+ years" line ticks up every January on its own.
const CAREER_START_YEAR = 2022;
const getYearsWorking = (): number => new Date().getFullYear() - CAREER_START_YEAR;

// Countries I've worked with clients/teams in, shown as small flags inline in
// the chapter heading. WHY images, not emoji: Windows browsers don't render
// flag emojis (same reason the Experience cards use /assets/flags/*.png).
const COUNTRIES: { name: string; flag: string }[] = [
   { name: 'United States', flag: '/assets/flags/us.png' },
   { name: 'Finland', flag: '/assets/flags/fi.png' },
   { name: 'Germany', flag: '/assets/flags/de.png' },
   { name: 'Denmark', flag: '/assets/flags/dk.png' },
   { name: 'Netherlands', flag: '/assets/flags/nl.png' },
];

interface Chapter {
   years: string;
   title: string;
   showFlags?: boolean; // the "5+ countries" chapter carries the flag row
   roles?: string[]; // company_name values from experiences, shown with logos
   text: string;
   tech: { name: string; logo: string }[];
}

// The About story, oldest first. Facts match the Experience data in
// lib/constants.ts (Vector Design US 2022; Invent, NeoTec, Pinesoft, XIIA,
// Rodin Group 2025-2026; Mohona Labs 2026).
const CHAPTERS: Chapter[] = [
   {
      years: '2022',
      title: 'Started shipping for real clients',
      text: "First professional role, building React front ends and learning what production really means: deadlines, edge cases and users who don't read docs.",
      tech: [
         { name: 'React', logo: '/assets/tech_logos/react.webp' },
         { name: 'TypeScript', logo: '/assets/tech_logos/ts.webp' },
      ],
   },
   {
      years: '2023-2025',
      title: 'Teams across 5+ countries',
      showFlags: true,
      text: 'Full stack work with companies in the US and Europe. Different time zones, cultures and ways of working, and every team taught me a new way of thinking.',
      tech: [
         { name: 'Next.js', logo: '/assets/tech_logos/nextjs.webp' },
         { name: 'Node', logo: '/assets/tech_logos/nodejs.webp' },
         { name: 'Django', logo: '/assets/tech_logos/django.svg' },
      ],
   },
   {
      years: '2026 · now',
      title: 'Building for others, and for myself',
      roles: ['Arrivanza', 'Mohona Labs'],
      text: "At Arrivanza I own the frontend of a hospitality platform, turning a dated interface into a clean, modern product. At Mohona Labs, my own independent studio, I'm building PauseRight, a break timer shipping on web, Android and Windows.",
      tech: [
         { name: 'Next.js', logo: '/assets/tech_logos/nextjs.webp' },
         { name: 'Tailwind', logo: '/assets/tech_logos/tailwind.webp' },
         { name: 'Django', logo: '/assets/tech_logos/django.svg' },
         { name: 'NestJS', logo: '/assets/tech_logos/nestjs.svg' },
         { name: 'React Native', logo: '/assets/tech_logos/react-native.svg' },
      ],
   },
];

// WHY look roles up from experiences: the logo, title, place and flag already
// live there for the Experience section, so About can't drift out of sync.
const rolesFor = (names: string[]) =>
   names
      .map((name) => experiences.find((e) => e.company_name === name))
      .filter((e): e is (typeof experiences)[number] => Boolean(e));

const About = () => {
   // WHY state + effect: the page is statically prerendered, so the server HTML
   // carries the build-time year. Recomputing after mount keeps the number correct
   // even if no redeploy happens after New Year, without a hydration mismatch.
   const [yearsWorking, setYearsWorking] = useState<number>(getYearsWorking);
   const chaptersRef = useRef<HTMLDivElement>(null);
   const fillRef = useRef<HTMLDivElement>(null);

   useEffect(() => {
      setYearsWorking(getYearsWorking());
      AOS.init({
         duration: 1200,
      });
   }, []);

   // The glowing line fills as the reader scrolls through the chapters. WHY a
   // ref + rAF instead of state: it changes on every scroll frame, and writing
   // the height straight to the element avoids re-rendering the section.
   useEffect(() => {
      const list = chaptersRef.current;
      const fill = fillRef.current;
      if (!list || !fill) return;
      let frame = 0;
      const paint = () => {
         frame = 0;
         const rect = list.getBoundingClientRect();
         // 0 when the list top reaches 60% down the viewport, 1 at its bottom
         const progress = Math.min(1, Math.max(0, (window.innerHeight * 0.6 - rect.top) / rect.height));
         fill.style.height = `${(progress * 100).toFixed(1)}%`;
      };
      const onScroll = () => {
         if (!frame) frame = requestAnimationFrame(paint);
      };
      paint();
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll);
      return () => {
         cancelAnimationFrame(frame);
         window.removeEventListener('scroll', onScroll);
         window.removeEventListener('resize', onScroll);
      };
   }, []);

   return (
      <section className="about_section" data-aos="fade-up-left" id="about">
         <h5>Get To Know</h5>
         <h2>About Me</h2>

         <div className="container about_story">
            <div className="about_story_side">
               <GlassTilt className="about_me" maxTilt={5} scale={1.02}>
                  <img className="about_me_image" src={Me} alt="MD Najrul Islam Sumon" />
               </GlassTilt>
               <div className="about_intro">
                  <h3>
                     I love the moment an idea turns into{' '}
                     <span className="about_gradient_text">something you can click.</span>
                  </h3>
                  <p>
                     Solo or in a team, I&apos;m happiest when I&apos;m learning something new
                     and making it feel simple.
                  </p>
                  <div className="about_stats">
                     {[
                        { value: `${yearsWorking}+`, label: 'Years' },
                        { value: '30+', label: 'Clients' },
                        { value: '70+', label: 'Projects' },
                     ].map((stat) => (
                        <GlassTilt as="div" className="about_stat" key={stat.label} maxTilt={8} scale={1.05}>
                           <b>{stat.value}</b>
                           <span>{stat.label}</span>
                        </GlassTilt>
                     ))}
                  </div>
               </div>
            </div>

            <div className="about_chapters" ref={chaptersRef}>
               {/* WHY an inner list: the track line is positioned against this
                   wrapper, so it stops at the last card instead of running on
                   past the CTA button into the next section. */}
               <div className="about_chapters_list">
               <div className="about_chapters_track" aria-hidden="true">
                  <div className="about_chapters_fill" ref={fillRef} />
               </div>

               {CHAPTERS.map((chapter) => (
                  <GlassTilt as="article" className="about_chapter" key={chapter.years}>
                     <span className="about_chapter_years">{chapter.years}</span>
                     <h4>
                        {chapter.title}
                        {chapter.showFlags && (
                           <span className="about_flags">
                              {COUNTRIES.map((c) => (
                                 <img
                                    key={c.name}
                                    src={c.flag}
                                    alt={c.name}
                                    title={c.name}
                                    width={40}
                                    height={30}
                                 />
                              ))}
                           </span>
                        )}
                     </h4>
                     {chapter.roles && (
                        <ul className="about_chapter_roles">
                           {rolesFor(chapter.roles).map((role) => (
                              <li key={role.company_name}>
                                 <span
                                    className="about_role_logo"
                                    // WHY inline: each logo's backdrop colour is data (iconBg), same as Experience
                                    style={{ background: role.iconBg }}
                                 >
                                    <img src={role.icon} alt="" width={40} height={40} />
                                 </span>
                                 <span className="about_role_text">
                                    <b>{role.company_name}</b>
                                    <small>
                                       {role.title} ·{' '}
                                       <img src={role.flag} alt="" width={40} height={30} />{' '}
                                       {role.company_location}
                                    </small>
                                 </span>
                              </li>
                           ))}
                        </ul>
                     )}
                     <p>{chapter.text}</p>
                     <ul className="about_chapter_tech">
                        {chapter.tech.map((t) => (
                           <li key={t.name}>
                              <img src={t.logo} alt="" width={16} height={16} />
                              {t.name}
                           </li>
                        ))}
                     </ul>
                  </GlassTilt>
               ))}

               </div>

               <a href="#contact" className="btn btn-primary about_story_cta">
                  Let&apos;s write the next chapter →
               </a>
            </div>
         </div>
      </section>
   );
};

export default About;
