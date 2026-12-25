import { useEffect } from 'react';
import { alerts, useAlerts } from '../live/alerts';
import { useLive } from '../live/store';

/** Only iPhones and iPads have `standalone`. Alerts need the page on the home screen there. */
const isOnlyATab = 'standalone' in navigator && !navigator.standalone;

/** Turns on a message at every wicket, which also comes while the phone is locked. */
export function AlertMe() {
  const { key, cycle, isBusy, problem } = useAlerts((state) => state);
  const now = useLive((state) => state.balls.at(-1)?.cycle);
  const isLive = useLive((state) => state.status === 'live');
  useEffect(() => {
    if (isLive) void alerts.load();
  }, [isLive]);

  if (!key || now === undefined) return null;
  if (!alerts.isSupported) return isOnlyATab && <HomeScreenFirst />;
  const isOn = cycle !== null && cycle >= now;
  const isOff = isBusy || !isLive;
  const text = isOn
    ? 'Alerts are on until this match ends.'
    : 'A message at every wicket, at most once a minute.';
  return (
    <section className={isOn ? 'alert-me on' : 'alert-me'}>
      <p id="alerts" role="status">
        {problem ? <b>{problem}</b> : isBusy ? 'One moment…' : text}
      </p>
      <button
        type="button"
        className={isOn ? 'link' : 'outlined'}
        aria-describedby="alerts"
        aria-disabled={isOff}
        onClick={() => !isOff && void (isOn ? alerts.turnOff() : alerts.turnOn())}
      >
        {isOn ? 'Turn off' : 'Alert me for this match'}
      </button>
    </section>
  );
}

function HomeScreenFirst() {
  return (
    <section className="alert-me">
      <p>
        <b>Want a message at every wicket?</b> On an iPhone, this page has to be on your home screen
        first: tap Share, then “Add to Home Screen”.
      </p>
    </section>
  );
}
