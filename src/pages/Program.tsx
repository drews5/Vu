import { useEffect, useRef, useState } from 'react';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Download } from 'lucide-react';
import { Seo } from '../components/Seo';

GlobalWorkerOptions.workerSrc = workerUrl;

export function Program() {
  const pages = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    const container = pages.current;
    if (!container) return;
    let cancelled = false;
    let activeRender: { cancel: () => void } | undefined;
    const loading = getDocument('/program.pdf');
    container.replaceChildren();

    async function render() {
      try {
        const pdf = await loading.promise;
        for (let number = 1; number <= pdf.numPages; number++) {
          if (cancelled) return;
          const page = await pdf.getPage(number);
          if (cancelled) return;
          const natural = page.getViewport({ scale: 1 });
          const scale = Math.min(2.5, 1600 / natural.width);
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          canvas.className = 'block h-auto w-full rounded-sm bg-white shadow-sm';
          canvas.setAttribute('role', 'img');
          canvas.setAttribute('aria-label', 'Showcase program page ' + number);
          const context = canvas.getContext('2d', { alpha: false });
          if (!context) throw new Error('Canvas unavailable');
          const task = page.render({ canvasContext: context, viewport });
          activeRender = task;
          await task.promise;
          if (cancelled) return;
          container!.appendChild(canvas);
          page.cleanup();
          if (number === 1) setStatus('ready');
        }
      } catch {
        if (!cancelled) setStatus('error');
      }
    }
    void render();
    return () => {
      cancelled = true;
      activeRender?.cancel();
      void loading.destroy().catch(() => {});
      container.replaceChildren();
    };
  }, []);

  return (
    <section className="mx-auto max-w-[840px] px-1 pt-3 pb-40 md:pt-4 md:pb-12">
      <Seo title="Winter Showcase Program" description="Read the Vocal U Winter Showcase 2026 program." path="/program" />
      <div className="mb-3 flex items-center justify-between gap-3 px-2 text-[#2B4C6F]">
        <h1 className="text-base font-semibold sm:text-lg">Winter Showcase Program</h1>
        <a href="/program.pdf" target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold hover:bg-[#8FA8C8]/15"><Download size={15} /> PDF</a>
      </div>
      <a href="https://givebutter.com/vu" target="_blank" rel="noopener noreferrer" className="mb-3 hidden items-center justify-between gap-3 rounded-xl bg-[#2B4C6F] px-4 py-3 text-sm font-semibold text-white md:flex"><span>Enjoying the show? Support Vocal U!</span><span>Donate ↗</span></a>
      {status === 'loading' && <p role="status" className="py-12 text-center text-sm text-[#526983]">Loading program…</p>}
      {status === 'error' && <p role="alert" className="rounded-xl bg-[#8FA8C8]/15 p-4 text-sm text-[#2B4C6F]">Unable to display the full program. <a href="/program.pdf" className="font-semibold underline">Open the PDF instead.</a></p>}
      <div ref={pages} className="flex flex-col gap-2 bg-[#8FA8C8]/10 p-1 sm:gap-3 sm:p-2" />
    </section>
  );
}
