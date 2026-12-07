import { lstat, readdir, realpath, unlink } from 'node:fs/promises'
import { join, relative } from 'node:path'

/** Only completed Whimbox wheels in the backend download cache belong to us. */
export async function cleanWheelCache(directory: string, keepWheel?: string) {
  if (!(await lstat(directory)).isDirectory()) return // Do not follow a junction or symlink.
  const root = await realpath(directory)
  const keep = keepWheel && await realpath(keepWheel)
  const entries = await readdir(root, { withFileTypes: true })
  await Promise.all(entries.map(async entry => {
    if (!entry.isFile() || !/^whimbox-[\w.+-]+\.whl$/i.test(entry.name)) return
    const file = join(root, entry.name)
    if (!keep || relative(keep, file) !== '') await unlink(file)
  }))
}
