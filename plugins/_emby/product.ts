import type { Any } from '../_media/api.ts';

export interface Product {
  popular: number;
  id: 'jellyfin' | 'emby';
  name: string;
  quiet: RegExp;
  pages: {
    home: string;
    tasks: string;
    libraries: string;
    users: string;
    item: (id: string, server: string) => string;
  };
  message: (text: string) => { query?: Record<string, string | number>; json?: unknown };
}

export interface Folder {
  Name: string;
  Id?: string;
  ItemId?: string;
  CollectionType?: string;
  Locations?: string[];
}
export const foldersOf = (lab: Any) => lab.get<Folder[]>('/Library/VirtualFolders');
export const idOf = ({ ItemId, Id, Name }: Folder) => String(ItemId ?? Id ?? Name);
