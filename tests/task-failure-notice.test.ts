import assert from 'node:assert/strict'
import test from 'node:test'
import { taskFailureNotice } from '../src/renderer/lib/task-failure-notice'

const event = {
  method: 'event.run.status',
  params: { source: 'task', phase: 'error', tool_id: 'nikki.all_in_one', run_id: 'r1', error: '请切换为窗口模式。' },
}
test('one stable notification per failed run, with the backend explanation', () => {
  assert.deepEqual(taskFailureNotice(event), {
    id: 'task-failure:r1', title: '一条龙运行失败', description: event.params.error,
  })
  assert.equal(taskFailureNotice({ ...event, params: { ...event.params, error: '', result: { message: '截图失败' } } })?.description, '截图失败')
})
test('logs, duplicate error events, completion and manual stops are not failure notices', () => {
  for (const method of ['event.run.log', 'event.error']) assert.equal(taskFailureNotice({ ...event, method }), undefined)
  for (const phase of ['started', 'completed', 'cancelled']) {
    assert.equal(taskFailureNotice({ ...event, params: { ...event.params, phase } }), undefined)
  }
})
