import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { cleanWheelCache } from '../src/main/services/wheel-cache'

test('only deletes completed Whimbox wheel files and respects the manually selected source', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'whimbox-wheel-cache-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const selected = 'whimbox-3.3.0-py3-none-any.whl'
  const untouched = ['installer.exe', 'other-1.whl', 'whimbox-4.whl.part', 'current.blockmap']
  await Promise.all([...untouched, selected, 'whimbox-3.2.0-py3-none-any.whl']
    .map(name => writeFile(join(dir, name), 'fixture')))
  await mkdir(join(dir, 'whimbox-folder.whl'))
  untouched.push('whimbox-folder.whl')

  await cleanWheelCache(dir, join(dir, selected))
  assert.deepEqual((await readdir(dir)).sort(), [...untouched, selected].sort())
  await cleanWheelCache(dir)
  assert.deepEqual((await readdir(dir)).sort(), untouched.sort())
})
