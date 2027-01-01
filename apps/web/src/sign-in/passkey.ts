import { ask } from '../live/call';

export const hasPasskeys = () =>
  typeof PublicKeyCredential !== 'undefined' && typeof PublicKeyCredential.parseRequestOptionsFromJSON === 'function';

export async function signInWithPasskey() {
  const options = await ask<PublicKeyCredentialRequestOptionsJSON>(
    '/api/auth/passkey/generate-authenticate-options',
    undefined,
    'GET',
  );
  const credential = await navigator.credentials.get({
    publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options),
  });
  if (!credential) throw new Error('No passkey was chosen');
  await ask('/api/auth/passkey/verify-authentication', { response: (credential as PublicKeyCredential).toJSON() });
}
