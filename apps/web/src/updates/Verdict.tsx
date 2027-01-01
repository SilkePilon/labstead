import { TextMorph } from '../components/arc/text-morph/text-morph';

const LONG = 30;
export const Verdict = ({ text }: { text: string }) =>
  text.length > LONG ? <span>{text}</span> : <TextMorph>{text}</TextMorph>;
