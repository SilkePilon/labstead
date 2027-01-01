import { ask } from '../live/call';
import { canMakePasskeys } from '../setup/passkey';

export async function addPasskey() {
  const options = await ask<PublicKeyCredentialCreationOptionsJSON>(
    '/api/auth/passkey/generate-register-options',
    undefined,
    'GET',
  );
  const credential = await navigator.credentials.create({
    publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
  });
  if (!credential) throw new Error('No passkey was created');
  await ask('/api/auth/passkey/verify-registration', { response: (credential as PublicKeyCredential).toJSON() });
}
export const whyNoPasskeys = ({ secure, passkeys }: { secure: boolean; passkeys: boolean }) =>
  !secure
    ? 'Passkeys need an https address'
    : !passkeys
      ? 'Passkeys need a name instead of an IP address'
      : canMakePasskeys()
        ? ''
        : 'This browser does not support passkeys';
