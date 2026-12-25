import { afterEach, expect, it, vi } from 'vitest';
import { createMemory } from '../src/live/memory';

afterEach(() => void vi.unstubAllGlobals());

function browser(kept: Record<string, string> = {}) {
  const getItem = (key: string) => kept[key] ?? null;
  const setItem = (key: string, value: string) => void (kept[key] = value);
  vi.stubGlobal('localStorage', { getItem, setItem });
}

it('gives back what was saved, each under its own name', () => {
  browser();
  const [login, score] = [createMemory<object>('login'), createMemory<object>('score')];
  expect(login.load()).toBeNull();
  login.save({ id: 1 });
  score.save({ runs: 88 });
  expect(login.load()).toEqual({ id: 1 });
  login.save(null);
  expect(login.load()).toBeNull();
  expect(score.load()).toEqual({ runs: 88 });
});

it('is empty if what was saved cannot be read', () => {
  browser({ score: '{"runs":8' });
  expect(createMemory('score').load()).toBeNull();
});

it('does not stop the page in a browser that blocks it, or when it is full', () => {
  const refuse = () => {
    throw new DOMException('no', 'SecurityError');
  };
  vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
  const memory = createMemory('score');
  expect(() => memory.save({ runs: 88 })).not.toThrow();
  expect(memory.load()).toBeNull();
});
