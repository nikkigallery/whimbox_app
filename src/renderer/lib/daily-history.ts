type Steps = Record<string, string[]>

// Keep observed game identities on disk. A single bound journal is a display
// rule, not proof that an unreadable UID belongs to that role.
export function dailyHistory(
  completed: Steps = {},
  failed: Steps = {},
  bindings: string[],
  current: string,
  gameUid = current
) {
  const owners = [
    ...new Set([...Object.keys(completed), ...Object.keys(failed)]),
  ]
  const sole = bindings.length === 1 ? bindings[0] : undefined
  const keys = sole === current ? owners : [gameUid]
  const successes = new Set(keys.flatMap(k => completed[k] ?? []))
  const failures = new Set(keys.flatMap(k => failed[k] ?? []))
  return {
    tasks: [...successes],
    failed: [...failures].filter(label => !successes.has(label)),
  }
}
