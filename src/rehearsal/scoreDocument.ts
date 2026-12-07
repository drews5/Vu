import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

const documents = new Map<string, { task: ReturnType<typeof getDocument>; readers: number }>();

export function openScoreDocument(url: string) {
  const entry = documents.get(url) ?? { task: getDocument({ url, isEvalSupported: false }), readers: 0 };
  documents.set(url, entry);
  entry.readers++;
  let released = false;
  return {
    promise: entry.task.promise,
    release() {
      if (released) return;
      released = true;
      if (--entry.readers) return;
      documents.delete(url);
      void entry.task.destroy().catch(() => {});
    },
  };
}
