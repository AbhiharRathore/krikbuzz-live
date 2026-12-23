import type { Status } from '../live/followMatch';

const TEXT: Record<Status, string> = {
  connecting: 'Connecting…',
  live: 'Live',
  reconnecting: 'Reconnecting…',
};

export function ConnectionPill({ status }: { status: Status }) {
  return (
    <p className={`pill ${status}`} role="status">
      {TEXT[status]}
    </p>
  );
}
