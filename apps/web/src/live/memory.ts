/** Something that this browser keeps for the next visit. */
export interface Memory<T> {
  load(): T | null;
  save(value: T | null): void;
}

/** Some browsers block this memory. Then it lasts only until the page is closed. */
export function createMemory<T>(key: string): Memory<T> {
  return {
    load() {
      try {
        return JSON.parse(localStorage.getItem(key) ?? 'null');
      } catch {
        return null;
      }
    },
    save(value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        // see above
      }
    },
  };
}
