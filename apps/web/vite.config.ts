import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Tells the service worker which files belong to the page, and names this version of them. */
function fillServiceWorker(): Plugin {
  return {
    name: 'fill-service-worker',
    apply: 'build',
    writeBundle({ dir }) {
      const read = (file: string) => readFileSync(path.join(dir!, file));
      const files = readdirSync(dir!, { recursive: true, encoding: 'utf8' })
        .map((file) => file.replaceAll('\\', '/'))
        // Not itself, and not the fonts for browsers that are too old for a service worker.
        .filter((file) => /\.\w+$/.test(file) && !/^sw\.js$|\.(woff|txt)$/.test(file))
        .sort();
      const hash = createHash('sha256');
      for (const file of files) hash.update(read(file));
      const paths = files.map((file) => (file === 'index.html' ? '/' : `/${file}`));
      const version = hash.digest('hex').slice(0, 12);
      const constants = `const FILES=${JSON.stringify(paths)},VERSION="${version}";\n`;
      writeFileSync(path.join(dir!, 'sw.js'), constants + read('sw.js'));
    },
  };
}

// `npm run dev:web` serves the page with instant updates; the API comes from `npm run dev`.
export default defineConfig({
  plugins: [react(), fillServiceWorker()],
  build: {
    rollupOptions: {
      input: ['index.html', 'src/sw.ts'],
      output: {
        // The service worker always has the same address, so that the browser finds a new version.
        entryFileNames: ({ name }) => (name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js'),
        // three.js never changes, so browsers keep its file when only our own code is new.
        manualChunks: { three: ['three'] },
      },
    },
    chunkSizeWarningLimit: 800,
  },
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
});
