import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
const script = `
  const config = require('./next.config.js');
  config.headers().then((rules) => {
    console.log(JSON.stringify(rules.flatMap((rule) => rule.headers)));
  });
`;

function readHeaders(nodeEnv) {
  const result = spawnSync(process.execPath, ['-e', script], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_ENV: nodeEnv,
      NEXT_PUBLIC_SUPABASE_URL: '',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: '',
    },
  });

  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout.trim());
}

test('HSTS is omitted from development responses', () => {
  const headers = readHeaders('development');
  assert.equal(headers.some((header) => header.key.toLowerCase() === 'strict-transport-security'), false);
  assert.ok(headers.some((header) => header.key === 'X-Content-Type-Options' && header.value === 'nosniff'));
  assert.ok(headers.some((header) => header.key === 'Content-Security-Policy'));
});

test('production keeps HSTS and omits development-only unsafe-eval', () => {
  const headers = readHeaders('production');
  const hsts = headers.find((header) => header.key.toLowerCase() === 'strict-transport-security');
  const csp = headers.find((header) => header.key === 'Content-Security-Policy')?.value ?? '';

  assert.equal(hsts?.value, 'max-age=31536000');
  assert.doesNotMatch(hsts?.value ?? '', /includeSubDomains/i);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /unsafe-eval/);
});
