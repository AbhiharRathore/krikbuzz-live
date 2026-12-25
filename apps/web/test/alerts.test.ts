import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAlerts } from '../src/live/alerts';
import { ApiError } from '../src/live/api';

const ADDRESS = { endpoint: 'https://push.test/1', keys: { p256dh: 'p', auth: 'a' } };
const api = {
  fetchAlertKey: vi.fn<() => Promise<string | null>>(),
  sendSubscription: vi.fn<(to: object) => Promise<number>>(),
};
const browser = {
  ready: vi.fn<() => Promise<unknown>>(),
  isAllowed: vi.fn<() => boolean>(),
  subscribe: vi.fn<(key: string) => Promise<object | null>>(),
  unsubscribe: vi.fn<() => Promise<unknown>>(),
};
/** What the browser remembers: the match with alerts. */
let saved: number | null;

beforeEach(() => {
  vi.resetAllMocks();
  saved = null;
  api.fetchAlertKey.mockResolvedValue('public');
  api.sendSubscription.mockResolvedValue(7);
  browser.isAllowed.mockReturnValue(true);
  browser.subscribe.mockResolvedValue(ADDRESS);
});

const memory = { load: () => saved, save: (cycle: number | null) => void (saved = cycle) };
const open = () => createAlerts({ api, browser, memory });
async function openAndLoad() {
  const alerts = open();
  await alerts.load();
  return alerts;
}

describe('offering alerts', () => {
  it('needs the key of the server', async () => {
    const { getState } = await openAndLoad();
    expect(getState()).toEqual({ key: 'public', cycle: null, isBusy: false, problem: null });
  });

  it('is not possible while the server has no key or cannot be reached', async () => {
    api.fetchAlertKey.mockResolvedValueOnce(null).mockRejectedValueOnce(new TypeError('offline'));
    const { load, getState } = await openAndLoad();
    expect(getState().key).toBeNull();
    await load();
    expect(getState().key).toBeNull();
    await load();
    expect(getState().key).toBe('public');
    await load();
    expect(api.fetchAlertKey).toHaveBeenCalledTimes(3); // it does not ask for what it has
  });

  it('waits for the service worker, which shows them', async () => {
    let start = () => {};
    browser.ready.mockReturnValue(new Promise<void>((resolve) => (start = resolve)));
    const { load, getState } = open();
    const loading = load();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(getState().key).toBeNull();
    start();
    await loading;
    expect(getState().key).toBe('public');
  });

  it('knows if the browser cannot do it', async () => {
    const { isSupported, load, getState, turnOn } = createAlerts({ api, browser: null, memory });
    expect(isSupported).toBe(false);
    await load(); // on an iPhone, the page then says what to do
    expect(getState().key).toBe('public');
    await turnOn();
    expect(api.sendSubscription).not.toHaveBeenCalled();
    expect(open().isSupported).toBe(true);
  });
});

describe('turning alerts on', () => {
  it('gives the address of this browser to the server, and keeps for which match', async () => {
    const { turnOn, getState } = await openAndLoad();
    const done = turnOn();
    expect(getState().isBusy).toBe(true);
    // At once: a browser only asks the fan right after a tap.
    expect(browser.subscribe.mock.calls).toEqual([['public']]);
    await done;
    expect(api.sendSubscription.mock.calls).toEqual([[ADDRESS]]);
    expect(getState()).toEqual({ key: 'public', cycle: 7, isBusy: false, problem: null });
    expect(saved).toBe(7);
  });

  it('happens once for two taps', async () => {
    const { turnOn } = await openAndLoad();
    await Promise.all([turnOn(), turnOn()]);
    expect(api.sendSubscription).toHaveBeenCalledTimes(1);
  });

  it('says what to do if the fan has not allowed it', async () => {
    browser.subscribe.mockResolvedValueOnce(null);
    const { turnOn, getState } = await openAndLoad();
    await turnOn();
    const problem = 'To get alerts, allow notifications for this website.';
    expect(getState()).toEqual({ key: 'public', cycle: null, isBusy: false, problem });
    expect(api.sendSubscription).not.toHaveBeenCalled();
    await turnOn();
    expect(getState()).toEqual({ key: 'public', cycle: 7, isBusy: false, problem: null });
  });

  it.each([
    [new ApiError('alerts_full'), 'Too many fans have alerts for this match already.'],
    [new TypeError('Failed to fetch'), "That didn't work. Please try again."],
  ])('says why the server did not take it: %s', async (err, problem) => {
    api.sendSubscription.mockRejectedValue(err);
    const { turnOn, getState } = await openAndLoad();
    await turnOn();
    expect(getState()).toEqual({ key: 'public', cycle: null, isBusy: false, problem });
    expect(saved).toBeNull();
  });
});

describe('after that', () => {
  it('they are still on after a reload', async () => {
    await (await openAndLoad()).turnOn();
    expect((await openAndLoad()).getState().cycle).toBe(7);
  });

  it('but not if the fan has blocked them in the browser', async () => {
    saved = 7;
    browser.isAllowed.mockReturnValue(false);
    expect((await openAndLoad()).getState().cycle).toBeNull();
  });

  it('can be turned off, also for the next visit', async () => {
    const { turnOn, turnOff, getState } = await openAndLoad();
    await turnOn();
    await turnOff();
    expect(browser.unsubscribe).toHaveBeenCalledTimes(1);
    expect(getState()).toEqual({ key: 'public', cycle: null, isBusy: false, problem: null });
    expect(saved).toBeNull();
  });

  it('stay on if turning them off did not work', async () => {
    browser.unsubscribe.mockRejectedValue(new Error('no'));
    const { turnOn, turnOff, getState } = await openAndLoad();
    await turnOn();
    await turnOff();
    const problem = "That didn't work. Please try again.";
    expect(getState()).toEqual({ key: 'public', cycle: 7, isBusy: false, problem });
    expect(saved).toBe(7);
  });
});
