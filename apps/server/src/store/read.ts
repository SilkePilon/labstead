import { readdirSync, readFileSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import { appFile, join, partFile, type ServiceFile, type StoreEntry } from './format.ts';

export const PARTS = 'parts.yaml';
type Raw = { services?: Record<string, object> };

const explain = (file: string, error: unknown): Error =>
  new Error(
    `${file}: ${
      error instanceof z.ZodError
        ? error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`).join(', ')
        : error instanceof Error
          ? error.message
          : error
    }`,
  );

export const readApp = (file: string, text: string, parts: Record<string, ServiceFile>): StoreEntry => {
  const id = file.replace(/\.yaml$/, '');
  try {
    const raw = parse(text) as Raw;
    const app = appFile.parse(raw);
    const services = Object.fromEntries(
      Object.entries(app.services).map(([name, service]) => {
        if (!service.use) return [name, service];
        const part = parts[service.use];
        if (!part) throw new Error(`There is no part ${service.use}`);
        return [name, join(part, service, raw.services?.[name] ?? {})];
      }),
    );
    return { ...app, id, services };
  } catch (error) {
    throw explain(file, error);
  }
};

export const readParts = (text: string): Record<string, ServiceFile> => {
  try {
    return partFile.parse(parse(text));
  } catch (error) {
    throw explain(PARTS, error);
  }
};

export const readStore = (folder: string, skip: (error: Error) => void): StoreEntry[] => {
  const names = readdirSync(folder).filter((name) => name.endsWith('.yaml') && name !== PARTS);
  const parts = readParts(readFileSync(joinPath(folder, PARTS), 'utf8'));
  return names.sort().flatMap((name) => {
    try {
      return [readApp(name, readFileSync(joinPath(folder, name), 'utf8'), parts)];
    } catch (error) {
      skip(error as Error);
      return [];
    }
  });
};
