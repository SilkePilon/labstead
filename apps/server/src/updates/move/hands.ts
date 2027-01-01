export interface Said {
  code: number;
  out: string;
  err: string;
}
export interface Ask {
  env?: Record<string, string>;
  input?: string;
  minutes?: number;
  line?(text: string): void;
}
export interface Hands {
  inside(command: string, ask?: Ask): Promise<Said>;
  beside(command: string, ask?: Ask): Promise<Said>;
  open(image: string): Promise<{ host: string }>;
  close(): Promise<void>;
}
export class Halt extends Error {
  readonly detail: string | undefined;
  constructor(message: string, detail?: string) {
    super(message);
    this.detail = detail;
  }
}

const lastLines = (text: string) => text.trim().split('\n').slice(-4).join(' ').slice(0, 400);
export const must = async (what: string, said: Promise<Said>): Promise<string> => {
  const { code, out, err } = await said;
  if (code !== 0) throw new Halt(`${what} failed`, lastLines(err || out));
  return out;
};
export const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
