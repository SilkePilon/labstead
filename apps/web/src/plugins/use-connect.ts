import type { Connection } from '@labstead/protocol';
import type { FieldInfo } from '@labstead/sdk';
import { useEffect, useRef, useState } from 'react';
import { CallFault, faultOf, run } from '../live/call';
import { serverNow } from '../live/time';
import { addressField, isLinked, type Target } from './target';

export interface Entry {
  id: string;
  info: FieldInfo;
  kept: boolean;
}
export interface Code {
  code: string;
  link: string;
  until: number;
  poll: string;
}
export type Step = 'idle' | 'testing' | 'reading' | 'joining' | 'code' | 'done';
const ASK_MS = 3000;
const labels: Partial<Record<FieldInfo['type'], string>> = {
  address: 'Address',
  secret: 'Key',
};
export const labelOf = (id: string, { label, type }: FieldInfo) =>
  label ?? labels[type] ?? id.slice(0, 1).toUpperCase() + id.slice(1).replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);

export function useConnect(target: Target, onDone?: (connection: Connection) => void) {
  const { plugin, found, connection } = target;
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [step, setStep] = useState<Step>('idle');
  const [fault, setFault] = useState('');
  const [faults, setFaults] = useState<Record<string, string>>({});
  const [code, setCode] = useState<Code | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  const place = addressField(plugin);
  const all = Object.entries(plugin.connect?.fields ?? {}).map(
    ([id, info]): Entry => ({ id, info, kept: Boolean(connection?.filled.includes(id)) }),
  );
  const known = (id: string, info: FieldInfo) =>
    connection?.fields[id] ?? (id === place ? found?.address : undefined) ?? String(info.default ?? '');
  const readField = ({ id, info }: Entry) => typed[id] ?? known(id, info);
  const isMain = ({ id, info, kept }: Entry) =>
    !info.optional && info.default === undefined && (info.type === 'secret' ? !kept : !known(id, info));
  const signs = Boolean(plugin.connect?.signIn);
  const asked = all.filter(isMain);
  const open = all.filter(({ id, info }) => !known(id, info));
  const login = open.filter(({ id, info }) => info.type === 'secret' || /^(user|login)/i.test(id));
  const usual = login.length ? login.slice(0, 2) : open.length ? open.slice(0, 1) : all.slice(0, 1);
  const main = asked.length || signs ? asked : usual;
  const more = all.filter((entry) => !main.includes(entry));
  const missing = all.filter((entry) => !entry.info.optional && !entry.kept && !readField(entry).trim());
  const free = !asked.length && !signs && !connection && found?.opens !== false && found?.where !== 'git';
  const ready = !missing.length && (free || main.every((entry) => entry.kept || readField(entry).trim()));

  const given = () =>
    Object.fromEntries(
      all.flatMap((entry) => {
        const value = readField(entry).trim();
        if (entry.id in typed || (value && entry.info.type !== 'secret')) return [[entry.id, value]];
        return [];
      }),
    );
  async function during(name: Step, work: () => Promise<Connection | undefined>) {
    if (step !== 'idle') return;
    setStep(name);
    setFault('');
    setFaults({});
    try {
      const made = await work();
      if (!alive.current) return;
      setTyped({});
      setStep('idle');
      if (made) onDone?.(made);
    } catch (error) {
      if (!alive.current) return;
      setFault(faultOf(error));
      setFaults(error instanceof CallFault ? error.fields : {});
      setStep('idle');
    }
  }

  useEffect(() => {
    if (!code) return;
    const timer = setInterval(async () => {
      const over = (text: string) => {
        setCode(null);
        setStep('idle');
        setFault(text);
      };
      if (serverNow() > code.until) return over('The code has expired');
      try {
        const answer = await run('connections.signed', { poll: code.poll });
        if (!alive.current || answer.state === 'waiting') return;
        over(answer.state === 'refused' ? 'The sign-in was declined or has expired' : '');
        if (answer.connection) onDone?.(answer.connection);
      } catch (error) {
        if (alive.current && !(error instanceof CallFault && error.status === 0)) over(faultOf(error));
      }
    }, ASK_MS);
    return () => clearInterval(timer);
  }, [code]);

  return {
    step,
    fault,
    faults,
    code,
    main,
    more,
    signs,
    ready,
    free,
    done: isLinked(target),
    place: place ? (typed[place] ?? known(place, plugin.connect!.fields[place]!)) : undefined,
    readField,
    write(id: string, value: string) {
      setTyped((now) => ({ ...now, [id]: value }));
      setFaults(({ [id]: _, ...rest }) => rest);
      setFault('');
    },
    link: () =>
      ready &&
      during('testing', () =>
        run('connections.save', {
          ...(connection ? { id: connection.id } : {}),
          plugin: plugin.id,
          fields: given(),
          ...(found?.app && !connection ? { app: found.app } : {}),
        }),
      ),
    unlock: () => found && during('reading', () => run('connections.unlock', { found: found.id })),
    join: () =>
      found &&
      during('joining', async () => {
        await run('discovery.join', { id: found.id });
        return undefined;
      }),
    async signIn() {
      if (step !== 'idle') return;
      setFault('');
      setStep('code');
      try {
        const begun = await run('connections.signIn', { plugin: plugin.id, fields: given() });
        if (alive.current) setCode(begun);
      } catch (error) {
        if (!alive.current) return;
        setFault(faultOf(error));
        setStep('idle');
      }
    },
    cancel() {
      setCode(null);
      setStep('idle');
    },
  };
}
export type Connect = ReturnType<typeof useConnect>;
