import { mkdtempSync, writeFileSync, chmodSync, rmSync, realpathSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { configuration, attest } = require('../../scripts/pilot02-prepare.cjs');

describe('Release candidate preparation fail-closed identity', () => {
  let dir: string; let env: Record<string, string>; let expected: Record<string, string>;
  const opaque = () => randomBytes(32).toString('hex');
  function target(role: string) {
    const url = new URL('postgresql://127.0.0.1:55434/vantara_pilot01?schema=public');
    url.username = role; url.password = opaque();
    return url.toString();
  }
  function changeUrl(key: string, change: (url: URL) => void) {
    const url = new URL(env[key]); change(url); env[key] = url.toString();
  }
  beforeEach(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'fc04-prepare-')));
    expected = { purpose: 'FC04_SYNTHETIC_RC', database: 'vantara_pilot01', port: '55434', systemIdentifier: '7716121953951405032', dataDirectory: dir };
    const file = join(dir, 'identity.json');
    writeFileSync(file, JSON.stringify(expected), { mode: 0o600 });
    // Generated solely in memory for configuration tests. Never connect, persist or print these credentials.
    env = { NODE_ENV: 'test', VANTARA_ENV: 'local', PILOT01_DEMO: 'synthetic-local-only', PILOT01_PASSWORD: opaque(), DATABASE_URL: target('vantara_pilot01_demo'), PILOT_RC_ADMIN_URL: target('vantara_rc_provisioner'), PILOT_RC_IDENTITY_FILE: file };
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  it('accepts only explicit private attestation and matching local URLs', () => { expect(configuration(env).expected).toEqual(expected); });
  // Test names contain labels only, never connection strings or generated values.
  it.each(['empty-runtime-password', 'production-runtime', 'production-environment', 'missing-demo-flag', 'missing-password', 'connection-override', 'billing-key', 'wrong-pilot-port', 'habitual-port', 'remote-admin', 'wrong-admin-role', 'missing-identity'])('rejects unsafe configuration before connecting: %s', kind => {
    switch (kind) {
      case 'empty-runtime-password': changeUrl('DATABASE_URL', url => { url.password = ''; }); break;
      case 'production-runtime': env.NODE_ENV = 'production'; break;
      case 'production-environment': env.VANTARA_ENV = 'production'; break;
      case 'missing-demo-flag': env.PILOT01_DEMO = ''; break;
      case 'missing-password': env.PILOT01_PASSWORD = ''; break;
      case 'connection-override': env.PGHOST = '127.0.0.1'; break;
      case 'billing-key': env.STRIPE_SECRET_KEY = opaque(); break;
      case 'wrong-pilot-port': changeUrl('DATABASE_URL', url => { url.port = '55432'; }); break;
      case 'habitual-port': changeUrl('DATABASE_URL', url => { url.port = '5432'; }); break;
      case 'remote-admin': changeUrl('PILOT_RC_ADMIN_URL', url => { url.hostname = 'remote.example.invalid'; }); break;
      case 'wrong-admin-role': changeUrl('PILOT_RC_ADMIN_URL', url => { url.username = 'postgres'; }); break;
      case 'missing-identity': env.PILOT_RC_IDENTITY_FILE = join(dir, 'missing.json'); break;
    }
    expect(() => configuration(env)).toThrow();
  });
  it('rejects protected Pilot directories even with an operator identity file', () => {
    const protectedDir = join(dir, 'vantara-pilot02-postgres'); mkdirSync(protectedDir);
    writeFileSync(env.PILOT_RC_IDENTITY_FILE, JSON.stringify({ ...expected, dataDirectory: protectedDir }));
    expect(() => configuration(env)).toThrow();
  });
  it('rejects permissive identity file or changed purpose', () => {
    chmodSync(env.PILOT_RC_IDENTITY_FILE, 0o644); expect(() => configuration(env)).toThrow();
    chmodSync(env.PILOT_RC_IDENTITY_FILE, 0o600); writeFileSync(env.PILOT_RC_IDENTITY_FILE, JSON.stringify({ ...expected, purpose: 'production' })); expect(() => configuration(env)).toThrow();
  });
  const valid = { database: 'vantara_pilot01', role: 'vantara_rc_provisioner', directory: 'unused', port: '55434', address: '127.0.0.1', replica: false, identifier: '7716121953951405032', marker: 'VANTARA_PILOT01_LOCAL_SYNTHETIC_ONLY', version: 180006 };
  it.each([{ database: 'another' }, { role: 'postgres' }, { directory: 'other' }, { port: '55432' }, { address: '192.168.1.2' }, { replica: true }, { identifier: '7716121953951405031' }, { marker: 'production' }, { version: 170000 }])('rejects effective server identity drift (%j)', async change => {
    await expect(attest({ $queryRaw: jest.fn().mockResolvedValue([{ ...valid, directory: expected.dataDirectory, ...change }]) }, expected)).rejects.toThrow();
  });
});
