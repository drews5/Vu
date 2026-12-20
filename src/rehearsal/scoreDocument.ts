import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { fileUrl } from './catalog';

GlobalWorkerOptions.workerSrc = workerUrl;

type OpenScore = { task: ReturnType<typeof getDocument>; readers: number; settled: boolean };
const openScores = new Map<string, OpenScore>();

// PDF.js 4 reports a worker exception if destroyed while acquiring its
// initial stream. A rapid queue change can reuse that in-flight document.
// When acquisition finishes, close it if no readers have returned.
function closeUnused(key: string, score: OpenScore) {
  if (score.readers || !score.settled) return;
  if (openScores.get(key) === score) openScores.delete(key);
  void score.task.destroy().catch(() => {});
}

// The reader and measure detector often open the same PDF concurrently.
// Share its download, worker and page cache only for as long as either needs it.
export function openScoreDocument(key: string) {
  let entry = openScores.get(key);
  if (!entry) {
    entry = { task: getDocument({ url: fileUrl(key), isEvalSupported: false }), readers: 0, settled: false };
    openScores.set(key, entry);
    const owned = entry;
    const settled = () => {
      owned.settled = true;
      closeUnused(key, owned);
    };
    void entry.task.promise.then(settled, () => {
      if (openScores.get(key) === owned) openScores.delete(key);
      settled();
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
      score.readers--;
      closeUnused(key, score);
    },
  };
}
