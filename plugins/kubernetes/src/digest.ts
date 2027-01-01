const { hash } = crypto as unknown as {
  hash(name: 'md5' | 'sha256', data: string | Uint8Array, encoding: 'hex'): string;
};

export const digest = (text: string): string => hash('md5', text, 'hex');
export const fingerprint = (bytes: Uint8Array): string => hash('sha256', bytes, 'hex');
