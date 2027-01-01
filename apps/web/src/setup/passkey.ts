import { ask } from '../live/call';

export const canMakePasskeys = () =>
  typeof PublicKeyCredential !== 'undefined' && typeof PublicKeyCredential.parseCreationOptionsFromJSON === 'function';

export async function createPasskey(ticket: string) {
  const options = await ask<PublicKeyCredentialCreationOptionsJSON>(
    `/api/auth/passkey/generate-register-options?context=${encodeURIComponent(ticket)}`,
    undefined,
    'GET',
  );
  const credential = await navigator.credentials.create({
    publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
  });
  if (!credential) throw new Error('No passkey was created');
  await ask('/api/auth/passkey/verify-registration', {
    response: (credential as PublicKeyCredential).toJSON(),
    createSession: true,
  });
}
