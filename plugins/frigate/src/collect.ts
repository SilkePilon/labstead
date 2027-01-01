import type { camera, Draft, stat } from '@labstead/sdk';
import { readDetections } from './detections.ts';
import { type CameraLab, pageAt } from './options.ts';
import type { FrigateConfig, Stats } from './shapes.ts';

const RECORDINGS = '/media/frigate/recordings';
const MIB = 1024 ** 2;
const GB = 1e9;

const titled = (name: string) => {
  const words = name.replaceAll(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const labelled = (labels: Map<string, number>) =>
  [...labels].sort((a, b) => b[1] - a[1]).map(([label, count]) => ({ type: titled(label), count }));

export async function collectCameras(lab: CameraLab): Promise<Draft<typeof camera>[]> {
  const [{ cameras }, stats] = await Promise.all([lab.get<FrigateConfig>('/api/config'), lab.get<Stats>('/api/stats')]);
  const used = Object.entries(cameras).filter(([, { enabled }]) => enabled !== false);
  const seen = await readDetections(
    lab,
    used.map(([id]) => id),
  );
  return used.map(([id, { friendly_name, record }]) => {
    const { count = 0, last, labels = new Map() } = seen.get(id) ?? {};
    const isOnline = (stats.cameras?.[id]?.camera_fps ?? 0) > 0;
    const isRecording = record?.enabled === true;
    return {
      id,
      name: friendly_name || titled(id),
      link: pageAt(lab, `/#${encodeURIComponent(id)}`),
      state: isOnline ? 'online' : 'offline',
      recording: isRecording && isOnline,
      detections: count,
      detectedAt: last === undefined ? undefined : Math.round(last * 1000),
      byType: labelled(labels),
      cannot: isRecording ? ['record'] : ['stopRecord', ...(record?.enabled_in_config === false ? ['record'] : [])],
    };
  });
}

export async function collectStats(lab: CameraLab): Promise<Draft<typeof stat>[]> {
  const { detectors = {}, service } = await lab.get<Stats>('/api/stats');
  const speeds = Object.values(detectors).flatMap(({ inference_speed }) => (inference_speed ? [inference_speed] : []));
  const space = service.storage[RECORDINGS];
  return [
    ...(speeds.length > 0
      ? [
          {
            id: 'detector',
            name: 'Detector speed',
            value: Math.round((speeds.reduce((sum, one) => sum + one, 0) / speeds.length) * 10) / 10,
            unit: 'ms',
            order: 1,
          },
        ]
      : []),
    ...(space?.used !== undefined && space.total
      ? [
          {
            id: 'storage',
            name: 'Recording disk',
            value: Math.round((space.used / space.total) * 1000) / 10,
            unit: '%',
            order: 2,
          },
          {
            id: 'free',
            name: 'Free for recordings',
            value: Math.round((((space.total - space.used) * MIB) / GB) * 10) / 10,
            unit: 'GB',
            order: 3,
          },
        ]
      : []),
  ];
}
