import assert from 'node:assert/strict'
import test from 'node:test'
import { OneDragonLauncher } from '../src/main/services/one-dragon-launcher'

function setup(autoStart: unknown = 'false', state = 'IDLE') {
  const requests: { method: string; params?: Record<string, unknown> }[] = []
  const launcher = new OneDragonLauncher({
    async sendRequest<T>(method: string, params?: Record<string, unknown>) {
      requests.push({ method, params })
      if (method === 'config.get') return { value: { value: autoStart } } as T
      if (method === 'session.get') return { state } as T
      if (method === 'task.run') return { task_id: 'task' } as T
      throw new Error(`Unexpected RPC: ${method}`)
    },
  })
  return { launcher, requests }
}

test('normal launches and unrelated arguments leave startup to the backend', async () => {
  const { launcher, requests } = setup()
  await launcher.onLaunch([], null)
  await launcher.onSessionReady('default')
  await launcher.onLaunch(['--startOneDragon=false', 'other-startOneDragon'], 'default')
  assert.deepEqual(requests, [])
})

test('waits for a session, coalesces launches and never replays on reconnect', async () => {
  const { launcher, requests } = setup()
  await launcher.onLaunch(['startOneDragon'], null)
  await launcher.onLaunch(['--startOneDragon'], null)
  assert.equal(requests.length, 0)
  await launcher.onSessionReady('first')
  await launcher.onSessionReady('next')
  assert.deepEqual(requests, [
    { method: 'config.get', params: { path: 'OneDragon.auto_start' } },
    { method: 'session.get', params: { session_id: 'first' } },
    {
      method: 'task.run',
      params: { session_id: 'first', tool_id: 'nikki.all_in_one', input: {} },
    },
  ])
})

test('does not repeat a configured auto-start, even if the task already finished', async () => {
  for (const value of ['true', 'TRUE', '1', 'yes', 'on']) {
    const { launcher, requests } = setup(value)
    await launcher.onLaunch(['--startOneDragon'], null)
    await launcher.onSessionReady('default')
    assert.deepEqual(requests.map(r => r.method), ['config.get'])
  }
})

test('matches the backend fallback for non-string config values', async () => {
  for (const value of [true, 1]) {
    const { launcher, requests } = setup(value)
    await launcher.onLaunch(['startOneDragon'], null)
    await launcher.onSessionReady('default')
    assert.equal(requests.filter(r => r.method === 'task.run').length, 1)
  }
})

test('a second instance can request a new run only when the session is idle', async () => {
  const busy = setup('false', 'RUNNING')
  await busy.launcher.onLaunch(['--startonedragon'], 'busy')
  assert.deepEqual(busy.requests.map(r => r.method), ['session.get'])

  const { launcher, requests } = setup('true')
  await Promise.all([
    launcher.onLaunch(['--startOneDragon'], 'idle'),
    launcher.onLaunch(['startOneDragon'], 'idle'),
  ])
  assert.deepEqual(requests.map(r => r.method), ['session.get', 'task.run'])
})

test('reports a failed config check without running or retrying on reconnect', async () => {
  let calls = 0
  const launcher = new OneDragonLauncher({
    async sendRequest() {
      calls++
      throw new Error('disconnected')
    },
  })
  await launcher.onLaunch(['startOneDragon'], null)
  await assert.rejects(launcher.onSessionReady('first'), /disconnected/)
  await launcher.onSessionReady('next')
  assert.equal(calls, 1)
})
