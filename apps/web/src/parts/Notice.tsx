import { useLive } from '../live/store';

/** "You're back. You missed 6 balls…" It is always on the page, so screen readers read it out. */
export function Notice() {
  const notice = useLive((state) => state.notice);
  return (
    <p className={`notice ${notice ? 'shown' : ''}`} role="status">
      {notice}
    </p>
  );
}
