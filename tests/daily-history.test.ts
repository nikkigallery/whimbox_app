import assert from 'node:assert/strict'
import test from 'node:test'
import { dailyHistory } from '../src/renderer/lib/daily-history'

const completed = {'local:未识别账号':['挖掘'], '123456789':['商城']}
const failed = {'987654321':['挖掘','家园']}

test('single binding shows successful, missing and different UIDs without duplicate outcomes', () => {
  for (const key of ['123456789','oversea:123456789']) {
    const history = dailyHistory(completed, failed, [key], key, '123456789')
    assert.deepEqual(new Set(history.tasks), new Set(['挖掘','商城']))
    assert.deepEqual(history.failed, ['家园'])
  }
})
test('multiple or no bindings preserve the original attribution', () => {
  for (const bindings of [[],['oversea:123456789','987654321']]) {
    assert.deepEqual(dailyHistory(completed, failed, bindings, 'oversea:123456789', '123456789'),
      {tasks:['商城'], failed:[]})
    assert.deepEqual(dailyHistory(completed, failed, bindings, 'local:未识别账号'),
      {tasks:['挖掘'], failed:[]})
  }
})
