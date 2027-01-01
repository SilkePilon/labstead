import { describe, expect, it } from 'vitest';
import { HIDDEN, hideSecrets, isSecretName, restoreSecrets } from '../../src/git/hide.ts';

const text = `# settings
DB_PASSWORD=demo-one
export API_KEY="demo two" # from the provider
TZ=Europe/Amsterdam
DATABASE_URL=postgres://alex:demo-three@db:5432/app
SECRET_FILE_MODE=true
PASSWORD_FILE=/run/secrets/demo
`;
const compose = `services:
  web:
    environment:
      - ADMIN_TOKEN=demo-four
      - PUID=1000
      - LINK=https://alex:demo-five@example.com/x
    env:
      - name: JWT_SECRET
        value: "demo-six"
      - name: MODE
        value: prod
      - name: OTHER_SECRET
        valueFrom:
          secretKeyRef:
            name: web
            key: other
---
apiVersion: v1
kind: Secret
metadata:
  name: web
stringData:
  plain: demo-seven
  file: |
    demo-eight
    demo-nine
type: Opaque
`;

describe('secrets in files', () => {
  it('knows names of secrets', () => {
    for (const name of ['DB_PASSWORD', 'token', 'N8N_ENCRYPTION_KEY', 'apiKey', 'SMTP_PASS', 'DATABASE_URL'])
      expect(isSecretName(name), name).toBe(true);
    for (const name of ['TZ', 'KEYBOARD', 'DB_PASSWORD_FILE', 'PUID', 'AUTHOR', 'IMMICH_VERSION'])
      expect(isSecretName(name), name).toBe(false);
  });
  it('hides every value and nothing else', () => {
    for (const source of [text, compose]) {
      const { text: shown } = hideSecrets(source);
      expect(shown).not.toMatch(/demo-(one|three|four|five|six|seven|eight|nine)|demo two/);
      expect(shown.split('\n').length).toBe(source.split('\n').length);
    }
    expect(hideSecrets(text).text).toContain('TZ=Europe/Amsterdam');
    expect(hideSecrets(text).text).toContain(`API_KEY="${HIDDEN}" # from the provider`);
    expect(hideSecrets(compose).text).toContain('value: prod');
    expect(hideSecrets(compose).text).toContain('key: other');
  });
  it('puts the values back after an edit', () => {
    for (const source of [text, compose])
      expect(restoreSecrets(hideSecrets(source).text, source)).toEqual({ text: source, lost: [] });
    const edited = hideSecrets(text)
      .text.replace('TZ=Europe/Amsterdam', 'TZ=UTC\nNEW=1')
      .replace(`DB_PASSWORD=${HIDDEN}`, 'DB_PASSWORD=changed');
    const { text: saved, lost } = restoreSecrets(edited, text);
    expect(lost).toEqual([]);
    expect(saved).toBe(text.replace('TZ=Europe/Amsterdam', 'TZ=UTC\nNEW=1').replace('demo-one', 'changed'));
  });
  it('tells when a hidden value has no original', () => {
    expect(restoreSecrets(`NEW_TOKEN=${HIDDEN}\n`, text).lost).toEqual(['NEW_TOKEN']);
    expect(restoreSecrets(`# ${HIDDEN}\n`, text).lost).toEqual(['value']);
  });
});
