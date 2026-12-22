// A separate process that only bowls, so that a test can kill it the hard way.
import { createPool } from '../src/db/pool';
import { startTicker } from '../src/simulator/ticker';

startTicker(createPool(process.argv[2]!), 'demo');
