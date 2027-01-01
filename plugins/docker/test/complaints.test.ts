import { expect, it } from 'vitest';
import { readComplaint } from '../src/setup/complaints.ts';

const file = `services:
  db:
    image: postgres
  web:
    image: nginx
    restrt: always
    ports: 80
    depends_on: [cache]
    networks: [back]
`;
it.each([
  ['validating /s/compose.yaml: services.web.restrt false schema', 'Unknown key “restrt” in web', 6],
  [
    "validating /s/compose.yaml: services.web additional properties 'restrt' not allowed",
    'Unknown key “restrt” in web',
    6,
  ],
  ["validating /s/compose.yaml:  additional properties 'servces' not allowed", 'Unknown key “servces”', undefined],
  ['validating /s/compose.yaml: services.web.ports must be a array', '“ports” in web must be a list', 7],
  [
    "decoding failed due to the following error(s): 'services[web].mem_limit' invalid size: 'lots'",
    '“mem_limit” in web has an invalid size: lots',
    undefined,
  ],
  [
    'service "web" depends on undefined service "cache": invalid compose project',
    'web depends on cache, which is not in the file',
    8,
  ],
  [
    'service "web" refers to undefined network back: invalid compose project',
    'web uses the network back, which is not in the file',
    9,
  ],
  ['invalid hostPort: abc', '“abc” is not a port', undefined],
  ['service "web" has neither an image nor a build context specified: invalid compose project', 'web has no image', 4],
  ['yaml: line 3: something strange', 'yaml: line 3: something strange', 3],
])('%s', (message, text, line) => {
  expect(readComplaint(message, file)).toEqual({ text, ...(line ? { line } : {}) });
});
