import { Suspense, type ReactNode } from 'react';
import { AnimatePresence, MotionConfig } from 'motion/react';
import { Header } from './Header';
import { Footer } from './Footer';

// Only public pages use the animated navigation, footer and page transitions.
export default function PublicLayout({ children, home, fallback }: {
  children: ReactNode;
  home: boolean;
  fallback: ReactNode;
}) {
  return (
    <MotionConfig reducedMotion="user">
      <Header />
      <main className={home ? '' : 'md:pt-[110px]'}>
        <Suspense fallback={fallback}>
          <AnimatePresence mode="wait">{children}</AnimatePresence>
        </Suspense>
      </main>
      <Footer />
    </MotionConfig>
  );
}
