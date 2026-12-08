import assert from 'node:assert/strict'
import test from 'node:test'
import { groupDailyHistory } from '../src/renderer/lib/daily-history'

test('one journal, two game UIDs: both selectable, with separate results', () => {
  for (const bound of ['123456789', 'oversea:123456789']) {
    const groups = groupDailyHistory({'123456789':['商城']}, {'987654321':['家园']}, [bound])
    assert.deepEqual([...groups.keys()], [bound, '987654321'])
    assert.deepEqual(groups.get(bound), {tasks:['商城'], failed:[]})
    assert.deepEqual(groups.get('987654321'), {tasks:[], failed:['家园']})
  }
})
test('anonymous OCR fallback only when no other account is known', () => {
  const rows = {'local:未识别账号':['挖掘'], '123456789':['商城']}
  const groups = groupDailyHistory(rows, {'local:未识别账号':['商城']}, ['123456789'])
  assert.equal(groups.size, 1)
  assert.deepEqual(new Set(groups.get('123456789')?.tasks), new Set(['挖掘','商城']))
  assert.deepEqual(groups.get('123456789')?.failed, [])
  for (const ids of [[], ['oversea:123456789', '987654321']]) {
    assert.equal(groupDailyHistory(rows, {}, ids).has('local:未识别账号'), false)
  }
})
test('distinct local login names and ambiguous records do not leak into the bound journal', () => {
  const groups = groupDailyHistory({'local:A':['商城'], 'local:B':['家园'], 'local:未识别账号':['挖掘']}, {}, ['123456789'])
  assert.deepEqual([...groups.keys()], ['123456789'])
  assert.deepEqual(groups.get('123456789'), {tasks:[], failed:[]})
})
