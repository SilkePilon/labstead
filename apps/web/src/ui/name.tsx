const LONG = 15;
const TAIL = [4, 8] as const;
const one = /^[^\s.]+$/;

export function splitName(text: string): [head: string, tail: string] | null {
  if (text.length < LONG || !one.test(text)) return null;
  const mark = [...text].findIndex((letter, i) => '-_:/'.includes(letter) && text.length - i <= TAIL[1]);
  const tail = mark < 0 || text.length - mark < TAIL[0] ? TAIL[0] + 1 : text.length - mark;
  return [text.slice(0, -tail), text.slice(-tail)];
}
export function Name({ children }: { children: string }) {
  const parts = splitName(children);
  if (!parts) return children;
  return (
    <span className="mid" title={children}>
      <span>{parts[0]}</span>
      <span>{parts[1]}</span>
    </span>
  );
}
export const named = <T,>(text: T) => (typeof text === 'string' ? <Name>{text}</Name> : text);
