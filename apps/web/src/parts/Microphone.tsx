import { questions } from '../live/ask';
import { useLive } from '../live/store';
import { useVoice, voice } from '../live/voice';

const LABELS = { nothing: 'Ask by voice', listening: 'Stop listening', reading: 'Stop reading' };
// The first one is from Lucide (lucide.dev, ISC licence).
const MICROPHONE = 'M12 19v3M19 10v2a7 7 0 0 1-14 0v-2M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0z';
const STOP = 'M6 6h12v12H6z';

/** Puts a spoken question into the box. While something is going on, it stops that. */
export function Microphone() {
  const doing = useVoice((state) => state.doing);
  const isOffline = useLive((state) => state.isOffline);
  const isFree = doing === 'nothing';
  return (
    <button
      type="button"
      className={`microphone ${doing}`}
      aria-label={LABELS[doing]}
      title={LABELS[doing]}
      aria-disabled={isFree && isOffline}
      onClick={() => (isFree ? !isOffline && questions.dictate() : voice.stop())}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={isFree ? MICROPHONE : STOP} />
      </svg>
    </button>
  );
}
