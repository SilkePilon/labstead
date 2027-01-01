export interface Owner {
  app: string;
  name: string;
  part: string;
}
export const owners = new Map<string, Owner>();
