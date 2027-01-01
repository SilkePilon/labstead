import { motion } from 'motion/react';
import { type ComponentType, useEffect, useLayoutEffect, useState } from 'react';
import { still } from '../dither/engine';
import { loadKinds } from '../live/kinds';
import { session } from '../live/session';
import { ui } from '../state/ui';
import { Icon } from '../ui/icon';
import { Account } from './Account';
import { Ahead } from './Ahead';
import { Assistant } from './Assistant';
import { Credentials } from './Credentials';
import { Dark } from './Dark';
import { Discovery } from './Discovery';
import { Importing } from './Importing';
import { Pages } from './Pages';
import { Platform } from './Platform';
import { Plugins } from './Plugins';
import { Row } from './Row';
import { dark, type StepId, stepOf } from './steps';
import { finish, resume, trip } from './trip';
import { Updates } from './Updates';
import { wordsOf } from './words';

const spring = { type: 'spring', visualDuration: 0.4, bounce: 0 } as const;
const LEAVE_MS = 170;
const bodies: Record<StepId, ComponentType> = {
  account: Account,
  platform: Platform,
  discovery: Discovery,
  import: Importing,
  plugins: Plugins,
  credentials: Credentials,
  updates: Updates,
  assistant: Assistant,
  pages: Pages,
};

type Words = readonly [title: string, note?: string];
function Says({ step, say }: { step: StepId; say: (words: Words) => void }) {
  const [title, note] = wordsOf[step]();
  useLayoutEffect(() => say([title, note]), [title, note]);
  return null;
}
function Head({ words: [title, note] }: { words: Words }) {
  const fault = trip.use((now) => now.fault);
  return (
    <motion.div
      layout="position"
      transition={spring}
      className="headline"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <motion.h1 key={title} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.32 }}>
        {title}
      </motion.h1>
      {(fault || note) && <p role="status">{fault ? <span className="warn-text">{fault}</span> : note}</p>}
    </motion.div>
  );
}

function Steps() {
  const step = trip.use((now) => now.step);
  const claimed = session.use((now) => now.boot?.state) === 'setup';
  const [shown, setShown] = useState(step);
  const [words, setWords] = useState<Words | null>(null);
  const leaving = shown !== step;
  useEffect(() => {
    ui.set({ light: stepOf(step).light });
    if (!leaving) return;
    const timer = setTimeout(() => setShown(step), still() ? 0 : LEAVE_MS);
    return () => clearTimeout(timer);
  }, [step]);
  useEffect(() => void scrollTo({ top: 0 }), [shown]);
  const Body = bodies[shown];
  return (
    <div className={`block setup${leaving ? ' leaving' : ''}`} data-step={shown}>
      <Ahead step={shown} />
      <Says key={`says ${shown}`} step={shown} say={setWords} />
      {words && <Head key={`head ${shown}`} words={words} />}
      <div key={shown} className="setup-body">
        <Body />
      </div>
      {claimed && (
        <button type="button" className="setup-skip" onClick={() => void finish(null)}>
          Skip setup <Icon name="forward" size={15} />
        </button>
      )}
    </div>
  );
}

export default function Setup() {
  const lit = trip.use((now) => now.lit);
  const [begun, setBegun] = useState(false);
  useEffect(() => {
    void loadKinds();
    resume();
    setBegun(true);
    if (!trip.get().lit) ui.set({ light: dark });
    return () => ui.set({ light: null });
  }, []);
  if (!begun) return null;
  return (
    <>
      <main className="page ready setting">
        {lit ? (
          <Steps />
        ) : (
          <div className="block setup" data-step="dark">
            <div className="setup-body">
              <Dark next={stepOf('account').light} onDone={() => trip.set({ lit: true })} />
            </div>
          </div>
        )}
      </main>
      <Row away={!lit} />
    </>
  );
}
