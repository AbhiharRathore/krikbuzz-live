import * as server from './api';
import { reasonFor } from './api';
import { createMemory, type Memory } from './memory';
import { createState, useStore } from './state';

const REFUSED = 'To get alerts, allow notifications for this website.';

interface Browser {
  /** Waits for the service worker, which shows the alerts. */
  ready(): Promise<unknown>;
  isAllowed(): boolean;
  /** Makes an address for alerts to this browser. Null if the fan does not allow it. */
  subscribe(key: string): Promise<object | null>;
  unsubscribe(): Promise<unknown>;
}

interface AlertsState {
  /** The public key of the server. Without it, there are no alerts. */
  key: string | null;
  /** The match with alerts. The server stops by itself when the next one starts. */
  cycle: number | null;
  isBusy: boolean;
  problem: string | null;
}

interface AlertsOptions {
  api: Pick<typeof server, 'fetchAlertKey' | 'sendSubscription'>;
  /** Null if it cannot show alerts. */
  browser: Browser | null;
  memory: Memory<number>;
}

/** Turns the wicket alerts of one match on and off. */
export function createAlerts({ api, browser, memory }: AlertsOptions) {
  const { getState, update, subscribe } = createState<AlertsState>({
    ...{ key: null, cycle: null, isBusy: false, problem: null },
  });

  async function load(): Promise<void> {
    if (getState().key) return;
    const key = await api.fetchAlertKey().catch(() => null);
    if (key) await browser?.ready();
    update({ key, cycle: browser?.isAllowed() ? memory.load() : null });
  }

  function keep(cycle: number | null): void {
    memory.save(cycle);
    update({ cycle });
  }

  /** One thing at a time. If it does not work, the page says why. */
  async function attempt(action: (browser: Browser, key: string) => Promise<void>): Promise<void> {
    const { key, isBusy } = getState();
    if (!browser || !key || isBusy) return;
    update({ isBusy: true, problem: null });
    try {
      await action(browser, key);
    } catch (err) {
      update({ problem: reasonFor(err) });
    }
    update({ isBusy: false });
  }

  return {
    ...{ getState, subscribe, load, isSupported: browser !== null },
    turnOn: () =>
      attempt(async (browser, key) => {
        const address = await browser.subscribe(key);
        if (address) keep(await api.sendSubscription(address));
        else update({ problem: REFUSED });
      }),
    /** The server finds out at the next wicket: the address does not exist any more. */
    turnOff: () =>
      attempt(async (browser) => {
        await browser.unsubscribe();
        keep(null);
      }),
  };
}

function findBrowser(): Browser | null {
  if (!('PushManager' in globalThis && 'Notification' in globalThis)) return null;
  const worker = navigator.serviceWorker;
  const find = async () => (await worker.ready).pushManager;
  const unsubscribe = async () => (await (await find()).getSubscription())?.unsubscribe();
  return {
    ready: () => worker.ready,
    isAllowed: () => Notification.permission === 'granted',
    async subscribe(key) {
      if ((await Notification.requestPermission()) !== 'granted') return null;
      await unsubscribe(); // an older address may belong to an older key
      const options = { userVisibleOnly: true, applicationServerKey: key };
      return (await (await find()).subscribe(options)).toJSON();
    },
    unsubscribe,
  };
}

export const alerts = createAlerts({
  ...{ api: server, browser: findBrowser(), memory: createMemory<number>('krikbuzz-alerts') },
});
export const useAlerts = <T>(pick: (state: AlertsState) => T): T => useStore(alerts, pick);
