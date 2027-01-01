import type { Draft, job } from '@labstead/sdk';

export interface Queue {
  name: string;
  isPaused: boolean;
  statistics: { active: number; failed: number; delayed: number; waiting: number; paused: number };
}

const usual: Record<string, string> = {
  thumbnailGeneration: 'Thumbnails',
  metadataExtraction: 'Metadata',
  videoConversion: 'Video conversion',
  smartSearch: 'Smart search',
  faceDetection: 'Face detection',
  facialRecognition: 'Facial recognition',
  ocr: 'Text recognition',
  duplicateDetection: 'Duplicate detection',
  library: 'External libraries',
  sidecar: 'Sidecar files',
};
const rare: Record<string, string> = {
  storageTemplateMigration: 'Storage template',
  migration: 'File migration',
  backgroundTask: 'Background tasks',
  search: 'Search',
  notifications: 'Notifications',
  editor: 'Photo edits',
  integrityCheck: 'Integrity check',
  workflow: 'Workflows',
};
const learning = ['smartSearch', 'faceDetection', 'ocr'];
const startable = new Set([...Object.keys(usual), 'storageTemplateMigration', 'migration']);

export const hasStart = (name: string) => startable.has(name);

const slugOf = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

export function collectQueues(queues: Queue[], page: string): Draft<typeof job>[] {
  const broken = queues.filter(({ name, statistics }) => learning.includes(name) && statistics.failed > 0);
  const isLearningDown = broken.length > 1;
  return queues.flatMap(({ name, isPaused, statistics }) => {
    const { active, failed, delayed } = statistics;
    const waiting = Math.max(statistics.waiting, statistics.paused) + delayed;
    const title = usual[name] ?? rare[name];
    if (!title || (!usual[name] && !active && !failed && !waiting && !isPaused)) return [];
    const isBusy = active > 0 || (waiting > 0 && !isPaused);
    const cause = isLearningDown && learning.includes(name) ? '. Machine learning may not answer' : '';
    return {
      id: name,
      name: title,
      state: isBusy ? 'running' : failed ? 'failed' : isPaused ? 'scheduled' : 'succeeded',
      enabled: !isPaused,
      waiting,
      active,
      failures: failed,
      problem: failed ? `${failed} failed in Immich${cause}` : undefined,
      cannot: [...(hasStart(name) && !isBusy ? [] : ['run']), ...(name === 'backgroundTask' ? ['disable'] : [])],
      link: `${page}/${slugOf(name)}`,
    };
  });
}
