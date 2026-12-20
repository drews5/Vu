import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { fileUrl } from './catalog';

GlobalWorkerOptions.workerSrc = workerUrl;

type OpenScore = { task: ReturnType<typeof getDocument>; readers: number };
const openScores = new Map<string, OpenScore>();

// The reader and measure detector often open the same PDF concurrently.
// Share its download, worker and page cache only for as long as either needs it.
export function openScoreDocument(key: string) {
  let entry = openScores.get(key);
  if (!entry) {
    entry = { task: getDocument({ url: fileUrl(key), isEvalSupported: false }), readers: 0 };
    openScores.set(key, entry);
    const owned = entry;
    void entry.task.promise.catch(() => {
      if (openScores.get(key) === owned) openScores.delete(key);
    });
  }
  const score = entry;
  score.readers++;
  let released = false;
  return {
    promise: score.task.promise,
    release() {
      if (released) return;
      released = true;
      if (--score.readers) return;
      if (openScores.get(key) === score) openScores.delete(key);
      void score.task.destroy().catch(() => {});
    },
  };
}
