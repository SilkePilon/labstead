import type { Imported } from '@labstead/sdk';

export interface Container {
  name: string;
  labels: Record<string, string>;
  variables: Record<string, string>;
}
export interface Inputs {
  files: Record<string, Uint8Array>;
  variables: Record<string, string>;
  containers?: Container[];
}
export interface FileWish {
  name: string;
  what: string;
  paths: string[];
  optional?: boolean;
  beside?: string[];
}
export interface Tool {
  id: string;
  name: string;
  logo: string;
  about: string;
  images: string[];
  files: FileWish[];
  upload?: FileWish[];
  more?(inputs: Inputs): string[];
  read(inputs: Inputs): Imported;
}
export class Unreadable extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Unreadable';
  }
}
