import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { hotelCalendarDay } from '../src/app/stay-date.ts';

test('today follows the property calendar across and on both sides of midnight UTC', () => {
  assert.equal(hotelCalendarDay(new Date('2026-11-17T01:00:00Z'), 'America/Monterrey'), '2026-11-16');
  assert.equal(hotelCalendarDay(new Date('2026-11-16T23:00:00Z'), 'Asia/Tokyo'), '2026-11-17');
});

// Run the actual formatter in separate browser-zone-equivalent processes. These
// expected calendar dates come from the API date fields, not another formatter.
test('stay calendar dates retain ES/EN days in Monterrey, UTC and a positive zone', () => {
  const fixtures = [
    ['2026-12-07T02:43:58.157Z', '7 dic 2026', 'Dec 7, 2026'],
    ['2026-12-09T02:43:58.157Z', '9 dic 2026', 'Dec 9, 2026'],
    ['2026-12-07', '7 dic 2026', 'Dec 7, 2026'],
    ['2026-03-31T23:59:59.999Z', '31 mar 2026', 'Mar 31, 2026'],
    ['2026-04-01T00:00:00.000Z', '1 abr 2026', 'Apr 1, 2026'],
    ['2026-12-31T23:59:59.999Z', '31 dic 2026', 'Dec 31, 2026'],
    ['2027-01-01T00:00:00.000Z', '1 ene 2027', 'Jan 1, 2027'],
    // Instants on either side of US spring/fall DST transitions must not
    // change arrival/departure calendar interpretation.
    ['2026-03-08T06:59:59.999Z', '8 mar 2026', 'Mar 8, 2026'],
    ['2026-03-08T07:00:00.000Z', '8 mar 2026', 'Mar 8, 2026'],
    ['2026-11-01T05:59:59.999Z', '1 nov 2026', 'Nov 1, 2026'],
    ['2026-11-01T06:00:00.000Z', '1 nov 2026', 'Nov 1, 2026'],
  ];
  for (const zone of ['America/Monterrey', 'UTC', 'Asia/Tokyo', 'America/New_York']) {
    const child = spawnSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', `
      import { formatStayDate } from './src/app/stay-date.ts';
      const fixtures = ${JSON.stringify(fixtures)};
      console.log(JSON.stringify(fixtures.map(([value]) =>
        [formatStayDate(value, 'es'), formatStayDate(value, 'en')])));
    `], { cwd: new URL('..', import.meta.url), env: { ...process.env, TZ: zone }, encoding: 'utf8' });
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout), fixtures.map(([, es, en]) => [es, en]), zone);
  }
});
