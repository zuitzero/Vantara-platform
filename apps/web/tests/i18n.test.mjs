import { test } from 'node:test';
import assert from 'node:assert/strict';
import { translate, requestStatusNotice, relativeAge } from '../src/app/translate.ts';
test('Spanish-first UI keeps English and persisted codes unchanged',()=>{
  assert.equal(translate('Sign in','es'),'Iniciar sesión');
  assert.equal(translate('Sign in','en'),'Sign in');
  assert.equal(translate('IN_PROGRESS','es'),'EN ATENCIÓN');
  assert.equal(translate('IN PROGRESS','es'),'EN ATENCIÓN');
  assert.equal(translate('COMPLETED','en'),'COMPLETED');
  assert.equal(translate('Unknown UI copy','es'),'Unknown UI copy');
  const title='DEMO towels';
  assert.match(requestStatusNotice(title,'COMPLETED','es'),/DEMO towels.*finalizada/);
  assert.match(requestStatusNotice(title,'COMPLETED','en'),/DEMO towels.*completed/);
});

test('relative times follow the selected language and preserve invalid-date safety',()=>{assert.equal(relativeAge('1970-01-01T00:00:00Z','es',60000),'hace 1 minuto');assert.equal(relativeAge('1970-01-01T00:00:00Z','en',60000),'1 minute ago');assert.equal(relativeAge('not-a-date','es',60000),'—');});
