const secretName =
  /(pass(word|wd|phrase)?|secret|token|api_?key|private_?key|credential|encryption_?key|access_?key|salt|auth_?key|_pw|_psk|_key)(_|\d|$)/i;
const notSecret = /(_FILE|_PATH|_URL|_ENABLED|_LENGTH|_EXPIR\w*|_TTL|_TIMEOUT|_ALGORITHM|_USER(NAME)?)$/i;
const carriesPassword = /^[a-z][a-z0-9+.-]*:\/\/[^:/@\s]*:[^@/\s]+@/i;

export const looksSecret = (name: string, value: string): boolean =>
  (secretName.test(name) && !notSecret.test(name) && !/^(|true|false|yes|no|\d{1,4})$/i.test(value)) ||
  carriesPassword.test(value);
