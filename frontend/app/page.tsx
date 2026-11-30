import Header from '@/components/sections/Header';
import About from '@/components/sections/About';
import LatestWriting from '@/components/sections/LatestWriting';
import Experience from '@/components/sections/Experience';
import Skills from '@/components/sections/Skills';
import Portfolio from '@/components/sections/Portfolio';
import Testimonials from '@/components/sections/Testimonials';
import Contact from '@/components/sections/Contact';
import Footer from '@/components/sections/Footer';

// Home page — same section order as the old Vite App.jsx <Home>. This is a
// server component that simply composes the (mostly client) section components;
// the global chrome (PreLoader + Nav) is rendered once in app/layout.tsx.
export default function HomePage() {
   return (
      <>
         <Header />
         <About />
         {/* Right after About so visitors learn there is a blog early. */}
         <LatestWriting />
         <Experience />
         <Skills />
         <Portfolio />
         <Testimonials />
         <Contact />
         <Footer />
      </>
   );
}
