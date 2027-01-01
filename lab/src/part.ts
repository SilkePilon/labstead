export type Part = {
  up(options: string[]): Promise<void>;
  down(options: string[]): Promise<void>;
  reset(options: string[]): Promise<void>;
  purge(): Promise<void>;
  status(): Promise<string[]>;
  check(): Promise<string[]>;
};
