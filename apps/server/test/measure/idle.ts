import { readConfig } from '../../src/config.ts';
import { start } from '../../src/start.ts';
import { testParts } from '../kit/parts.ts';

const running = await start(readConfig(process.env), testParts(), []);
process.once('SIGTERM', () => void running.stop().then(() => process.exit(0)));
