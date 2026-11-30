import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { fontYearbook } from '../styles/fonts';

export interface LightboxPhoto {
  src: string;
  title: string;
  subtitle?: string;
  alt: string;
}

export function PhotoLightbox({
  photos,
  activeIndex,
  onClose,
  onSelectIndex,
}: {
  photos: LightboxPhoto[];
  activeIndex: number | null;
  onClose: () => void;
  onSelectIndex: (index: number) => void;
}) {
  const currentPhoto = activeIndex !== null ? photos[activeIndex] ?? null : null;
  const hasMultiple = photos.length > 1;

  useEffect(() => {
    if (activeIndex === null) return;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      } else if (hasMultiple && event.key === 'ArrowLeft') {
        onSelectIndex((activeIndex - 1 + photos.length) % photos.length);
      } else if (hasMultiple && event.key === 'ArrowRight') {
        onSelectIndex((activeIndex + 1) % photos.length);
      }
    };

    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus();
    };
  }, [activeIndex, hasMultiple, onClose, onSelectIndex, photos.length]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {currentPhoto && activeIndex !== null && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 sm:p-6">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-[#132539]/88 backdrop-blur-md"
          />
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="relative z-[221] flex max-h-[90svh] w-full max-w-4xl flex-col overflow-hidden rounded-[20px] border border-white/20 bg-white shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-label={currentPhoto.title}
          >
            <button
              type="button"
              onClick={onClose}
              className="absolute right-3 top-3 z-20 rounded-full bg-[#132539]/70 p-2 text-white transition-colors hover:bg-[#132539] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white cursor-pointer"
              aria-label="Close photo viewer"
            >
              <X className="h-6 w-6" />
            </button>

            <div className="relative flex min-h-0 flex-1 items-center justify-center bg-[#0f1f30]">
              <img
                src={currentPhoto.src}
                alt={currentPhoto.alt}
                className="vu-photo max-h-[70svh] w-full object-contain"
              />
              {hasMultiple && (
                <>
                  <button
                    type="button"
                    onClick={() => onSelectIndex((activeIndex - 1 + photos.length) % photos.length)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2.5 text-[#2B4C6F] shadow-md transition-transform hover:scale-105 cursor-pointer"
                    aria-label="Previous photo"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectIndex((activeIndex + 1) % photos.length)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2.5 text-[#2B4C6F] shadow-md transition-transform hover:scale-105 cursor-pointer"
                    aria-label="Next photo"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 bg-white px-5 py-4 text-[#2B4C6F]">
              <div>
                <h3 className="text-lg md:text-xl font-yearbook" style={fontYearbook}>
                  {currentPhoto.title}
                </h3>
                {currentPhoto.subtitle && (
                  <p className="text-sm text-[#486488]" style={{ fontFamily: 'Inter, sans-serif' }}>
                    {currentPhoto.subtitle}
                  </p>
                )}
              </div>
              {hasMultiple && (
                <span className="text-xs font-semibold text-[#486488]" style={{ fontFamily: 'Inter, sans-serif' }}>
                  {activeIndex + 1} / {photos.length}
                </span>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
