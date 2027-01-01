import { DatabaseSync } from 'node:sqlite';
import { mcp } from '@better-auth/mcp';
import { passkey } from '@better-auth/passkey';
import { getMigrations } from 'better-auth/db/migration';
import { jwt } from 'better-auth/plugins/jwt';
import { expect, it } from 'vitest';
import { options } from '../src/auth/models.ts';
import { authTables } from '../src/auth/tables.ts';

it('has every table and column that Better Auth needs', async () => {
  const database = new DatabaseSync(':memory:');
  database.exec(authTables);
  const { toBeAdded, toBeCreated } = await getMigrations({
    ...options.models,
    database,
    secret: 'kR7'.repeat(20),
    baseURL: 'https://home.example.com',
    plugins: [
      passkey({ schema: options.passkey }),
      jwt({ schema: options.jwt }),
      mcp({ loginPage: '/', consentPage: '/', resource: 'https://home.example.com/mcp', schema: options.oauth }),
    ],
  });
  expect({ toBeAdded, toBeCreated }).toEqual({ toBeAdded: [], toBeCreated: [] });
});
