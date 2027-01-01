import { readFile } from 'node:fs/promises';
import { startLookups } from './lookups.ts';
import { startStreams } from './streams.ts';
import { startVisits } from './visits.ts';

const { docker } = JSON.parse(await readFile('/lab.json', 'utf8'));
startLookups();
startVisits();
await Promise.all(startStreams(docker.apps.jellyfin));
