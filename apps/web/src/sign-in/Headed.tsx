import type { ReactNode } from 'react';
import { TextMorph } from '../components/arc/text-morph/text-morph';

export const Headed = ({ title, note, children }: { title: string; note: string; children: ReactNode }) => (
  <main className="page ready setting">
    <div className="block setup">
      <div className="headline">
        <TextMorph as="h1">{title}</TextMorph>
        <p role="status">{note}</p>
      </div>
      <div className="setup-body">{children}</div>
    </div>
  </main>
);
