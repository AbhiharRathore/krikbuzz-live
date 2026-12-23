// A separate process that only bowls, so that a test can kill it the hard way.
import { startTicker } from '../src/simulator/ticker';
import { noBus } from './testDb';

startTicker(process.argv[2]!, noBus, 'demo');
