import { createApp } from './app';
import { loadConfig } from './config';
import { createPool } from './db/pool';
import { startSimulator } from './simulator/runner';

function main(): void {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);
  const app = createApp({ pool, jwtSecret: config.jwtSecret });

  const server = app.listen(config.port, () => {
    console.log(`Server listening on http://localhost:${config.port}`);
    startSimulator(pool, 'demo', config.simIntervalMs);
  });
  server.on('error', fail);
}

function fail(err: unknown): never {
  console.error('Server failed to start:', err instanceof Error ? err.message : err);
  process.exit(1);
}

try {
  main();
} catch (err) {
  fail(err);
}
