import { randomBytes, randomInt } from 'node:crypto';

const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
export const randomText = ({ length, hex }: { length: number; hex: boolean }): string =>
  hex
    ? randomBytes(Math.ceil(length / 2))
        .toString('hex')
        .slice(0, length)
    : Array.from({ length }, () => letters[randomInt(letters.length)]).join('');
