import type { Gate } from '../registry/gate.ts';
import type { Oci } from '../registry/oci.ts';
import { type ChartInfo, chartInfo, type RawChart, readIndex } from './index-file.ts';
import type { ChartRef } from './ref.ts';

export interface ChartList {
  versions: string[];
  mark?: string;
  read(version: string): Promise<ChartInfo | undefined>;
}

const largest = 48 * 1024 * 1024;

export const createCharts = (gate: Gate, oci: Oci) => ({
  async list(chart: ChartRef, mark?: string): Promise<ChartList | 'same'> {
    const { image, address, name } = chart;
    if (image) {
      const { tags } = await oci.tags(image);
      return {
        versions: tags.map((tag) => tag.replace('_', '+')),
        async read(version) {
          const manifest = await oci.manifest(image, version.replace('+', '_'));
          if (!manifest.config) return undefined;
          const raw = JSON.parse(await oci.blob(image, manifest.config)) as RawChart;
          return chartInfo(raw, manifest.annotations['org.opencontainers.image.created']);
        },
      };
    }
    const reply = await gate.ask(`${address}/index.yaml`, {
      headers: mark ? { 'if-none-match': mark } : {},
      ok: [304],
      most: largest,
    });
    if (reply.status === 304) return 'same';
    const entries = readIndex(reply.text(), name);
    const etag = reply.headers.get('etag');
    return {
      versions: entries.map(({ version }) => version),
      ...(etag && { mark: etag }),
      read: async (version) => entries.find((entry) => entry.version === version)?.read(),
    };
  },
});
export type Charts = ReturnType<typeof createCharts>;
