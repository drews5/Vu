import { renderPracticeAudio, type PracticeAudioRequest } from './practiceAudio';

const output = self as unknown as {
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

self.addEventListener('message', (event: MessageEvent<PracticeAudioRequest>) => {
  try {
    renderPracticeAudio(event.data, (label, audio) => output.postMessage({ label, audio }, [audio]));
    output.postMessage({ done: true });
  } catch (error) {
    output.postMessage({ error: error instanceof Error ? error.message : 'Could not generate practice audio.' });
  }
});
