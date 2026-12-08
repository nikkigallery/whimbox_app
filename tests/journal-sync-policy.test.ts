import assert from 'node:assert/strict'
import test from 'node:test'
import { KEEPALIVE_INTERVAL_MS as period, syncJournalAccount } from '../src/main/services/journal-sync-policy'

const now = 4 * period
const auth = {data: {reason: 'journal_auth_expired'}}
async function check(age: number | undefined, error?: unknown, cooldown = 0, renewalError?: Error) {
  const calls: string[] = []
  const work = syncJournalAccount(age === undefined ? undefined : {lastVerified: now-age}, cooldown,
    async () => { calls.push('api'); if (error) throw error },
    async () => { calls.push('map'); if (renewalError) throw renewalError }, now)
  return {calls, error: await work.then(()=>undefined, e=>e)}
}

test('startup and ordinary polling reuse verified credentials without opening a window', async () => {
  assert.deepEqual(await check(300000), {calls:['api'],error:undefined})
})
test('due keepalive and legacy profiles use the browser', async () => {
  assert.deepEqual((await check(period)).calls,['api','map'])
  assert.deepEqual((await check(undefined)).calls,['map'])
})
test('only explicit auth failure triggers immediate renewal', async () => {
  assert.deepEqual(await check(1,auth),{calls:['api','map'],error:undefined})
  for (const e of [new Error('timeout'),{data:{detail:'角色身份已改变，请重新登录'}}]) {
    assert.deepEqual(await check(period,e),{calls:['api'],error:e})
  }
})
test('keepalive cooldown does not suppress five-minute data sync', async () => {
  assert.deepEqual(await check(period,undefined,now+1),{calls:['api'],error:undefined})
  assert.deepEqual(await check(1,auth,now+1),{calls:['api'],error:auth})
})

test('a failed scheduled renewal does not invalidate fresh journal data', async () => {
  const failed = new Error('美鸭梨会话未能自动续期，请重新登录')
  assert.deepEqual(await check(period, undefined, 0, failed), {calls:['api','map'],error:undefined})
  assert.deepEqual(await check(period, auth, 0, failed), {calls:['api','map'],error:failed})
  assert.deepEqual(await check(undefined, undefined, 0, failed), {calls:['map'],error:failed})
})

test('a transient startup error gets one silent data retry, without opening a login window', async () => {
  const unavailable = {data:{reason:'journal_unavailable'}}
  for (const recovers of [true,false]) {
    let attempts = 0, waits = 0
    const sync = syncJournalAccount({lastVerified:now}, 0, async () => {
      if (++attempts === 1 || !recovers) throw unavailable
    }, async () => assert.fail('unexpected renewal'), now, async () => { waits++ })
    if (recovers) await sync
    else await assert.rejects(sync, e => e === unavailable)
    assert.equal(attempts, 2)
    assert.equal(waits, 1)
  }
})
