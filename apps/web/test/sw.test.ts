import { beforeEach, describe, expect, it, vi } from 'vitest';

// The service worker runs outside of the page, so its whole world is made up here.
const HOME = 'https://krik.test';
const FILES = ['/', '/assets/app-1a2b.js', '/icon-192.png'];

type Listener = (event: object) => void;
let listeners: Record<string, Listener>;
/** What is on the device: for every version, the files in it. */
let kept: Map<string, Map<string, string>>;
let network: (path: string) => Promise<Response>;
const skipWaiting = vi.fn();
const showNotification = vi.fn(async () => {});
/** The pages that are open. */
const matchAll = vi.fn<(which: object) => Promise<{ focus(): Promise<void> }[]>>();
const openWindow = vi.fn(async () => {});

beforeEach(async () => {
  listeners = {};
  kept = new Map();
  network = async (path) => new Response(`new ${path}`);
  const open = async (name: string) => {
    if (!kept.has(name)) kept.set(name, new Map());
    return {
      async addAll(files: string[]) {
        for (const file of files) kept.get(name)!.set(file, await (await network(file)).text());
      },
    };
  };
  const match = async (path: string) => {
    const text = [...kept.values()].map((files) => files.get(path)).find((found) => found);
    return text === undefined ? undefined : new Response(text);
  };
  const remove = async (name: string) => kept.delete(name);
  vi.stubGlobal('caches', { open, match, delete: remove, keys: async () => [...kept.keys()] });
  vi.stubGlobal('fetch', ({ url }: Request) => network(new URL(url).pathname));
  vi.stubGlobal('self', {
    location: { origin: HOME },
    addEventListener: (name: string, listener: Listener) => (listeners[name] = listener),
    ...{ skipWaiting, registration: { showNotification }, clients: { matchAll, openWindow } },
  });
  vi.stubGlobal('FILES', FILES);
  vi.stubGlobal('VERSION', 'v2');
  vi.resetModules();
  await import('../src/sw');
});

/** Tells it that something has happened, and waits until it is done with that. */
async function run(name: string, details?: object): Promise<void> {
  let work: Promise<unknown> | undefined;
  listeners[name]!({ ...details, waitUntil: (promise: Promise<unknown>) => (work = promise) });
  await work;
}

/** What the page gets, or null if the service worker keeps out of it. */
async function ask(path: string, init?: RequestInit): Promise<string | null> {
  let answer: Promise<Response> | undefined;
  const request = new Request(new URL(path, HOME), init);
  listeners.fetch!({ request, respondWith: (given: Promise<Response>) => (answer = given) });
  if (!answer) return null;
  const res = await answer;
  return res.type === 'error' ? 'error' : res.text();
}

const offline = () => Promise.reject(new TypeError('Failed to fetch'));

describe('without a network', () => {
  it('opens the page with all of its files', async () => {
    await run('install');
    network = offline;
    expect(await ask('/')).toBe('new /');
    expect(await ask('/?from=home')).toBe('new /');
    expect(await ask('/assets/app-1a2b.js')).toBe('new /assets/app-1a2b.js');
    expect(await ask('/icon-192.png')).toBe('new /icon-192.png');
  });

  it('has nothing if it was never installed', async () => {
    network = offline;
    expect(await ask('/')).toBe('error');
  });
});

describe('with a network', () => {
  it('gets the newest page, but a file with its version in the name only once', async () => {
    await run('install');
    network = async (path) => new Response(`newer ${path}`);
    expect(await ask('/')).toBe('newer /');
    expect(await ask('/icon-192.png')).toBe('newer /icon-192.png');
    expect(await ask('/assets/app-1a2b.js')).toBe('new /assets/app-1a2b.js');
  });

  it('shows the page also while the server is down', async () => {
    await run('install');
    network = async () => new Response('Bad Gateway', { status: 502 });
    expect(await ask('/')).toBe('new /');
  });
});

it('keeps out of everything else, above all the API', async () => {
  await run('install');
  const body = '{"text":"Hello"}';
  expect(await ask('/api/matches')).toBeNull();
  expect(await ask('/api/matches/demo/scorecard')).toBeNull();
  expect(await ask('/api/matches/demo/chat', { method: 'POST', body })).toBeNull();
  expect(await ask('/', { method: 'POST', body })).toBeNull();
  expect(await ask('/assets/another-page.js')).toBeNull();
  expect(await ask('https://elsewhere.test/')).toBeNull();
});

it('replaces the version before it, without waiting until all pages are closed', async () => {
  kept.set('v1', new Map([['/', 'old /']]));
  await run('install');
  expect(skipWaiting).toHaveBeenCalled();
  await run('activate');
  expect([...kept.keys()]).toEqual(['v2']);
  network = offline;
  expect(await ask('/')).toBe('new /');
});

it('stays with the version before it if a file is missing', async () => {
  skipWaiting.mockClear();
  network = async (path) => (path === '/icon-192.png' ? offline() : new Response('new'));
  await expect(run('install')).rejects.toThrow();
  expect(skipWaiting).not.toHaveBeenCalled();
});

describe('an alert', () => {
  const alert = { title: 'Out! Mumbai 88/7', body: 'Kale is bowled by Nagar.' };
  const close = vi.fn();
  const tap = () => run('notificationclick', { notification: { close } });
  beforeEach(() => void vi.clearAllMocks());

  it('shows a wicket, in place of the one before, and makes a sound again', async () => {
    await run('push', { data: { json: () => alert } });
    const options = { body: alert.body, icon: '/icon-192.png', tag: 'wicket', renotify: true };
    expect(showNotification.mock.calls).toEqual([[alert.title, options]]);
  });

  it('opens the page with a tap', async () => {
    matchAll.mockResolvedValue([]);
    await tap();
    expect(close).toHaveBeenCalled();
    expect(openWindow.mock.calls).toEqual([['/']]);
  });

  it('goes to the page if it is open already', async () => {
    const focus = vi.fn(async () => {});
    matchAll.mockResolvedValue([{ focus }]);
    await tap();
    // Also a page that was opened before the service worker was there.
    expect(matchAll).toHaveBeenCalledWith({ type: 'window', includeUncontrolled: true });
    expect(focus).toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });
});
