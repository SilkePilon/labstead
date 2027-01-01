import type { Waiting } from '@labstead/protocol';
import { useState } from 'react';
import { safeLink } from '../lib/safe-link';

const FEW = 6;
export function Notes({ notes, packages = [] }: Pick<Waiting, 'notes' | 'packages'>) {
  const [all, setAll] = useState(false);
  const text = notes?.text ?? [];
  const sorted = [...packages].sort((a, b) => Number(b.security ?? false) - Number(a.security ?? false));
  const lines = text.length
    ? text
    : sorted.map(
        ({ name, installed, available, security }) =>
          `${name}${installed ? ` ${installed}` : ''}${available ? ` → ${available}` : ''}${security ? ', security fix' : ''}`,
      );
  const shown = all ? lines : lines.slice(0, FEW);
  const link = safeLink(notes?.link);
  return (
    <section className="up-changes">
      <h4>
        {text.length || !lines.length ? 'Release notes' : 'Packages'}
        {link && (
          <a className="up-source" href={link} target="_blank" rel="noreferrer">
            Full release notes
          </a>
        )}
      </h4>
      {lines.length ? (
        <ul>
          {shown.map((line, i) => (
            <li key={`${i} ${line}`}>{line}</li>
          ))}
        </ul>
      ) : (
        <p className="up-missing">{link ? 'Only on the website of the project' : 'Not published for this version'}</p>
      )}
      {lines.length > FEW && (
        <button type="button" className="up-source left" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show less' : `${lines.length - FEW} more`}
        </button>
      )}
    </section>
  );
}
