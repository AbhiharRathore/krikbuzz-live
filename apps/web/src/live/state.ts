import { useSyncExternalStore } from 'react';

/** One object, and everybody who wants to know when it changes. */
export function createState<T extends object>(initial: T) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    update(change: Partial<T>): void {
      state = { ...state, ...change };
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

interface Store<S> {
  getState(): S;
  subscribe(listener: () => void): () => void;
}

/** Reads one part of a store, and draws the component again when that part changes. */
export function useStore<S, T>({ getState, subscribe }: Store<S>, pick: (state: S) => T): T {
  return useSyncExternalStore(subscribe, () => pick(getState()));
}
