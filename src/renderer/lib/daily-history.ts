type Steps = Record<string, string[]>
type FailureReasons = Record<string, Record<string, string>>
const unknownAccount = 'local:未识别账号'

export function groupDailyHistory(
  completed: Steps = {}, failed: Steps = {}, bindings: string[], snapshots: string[] = []
) {
  const journals = new Set([...bindings, ...snapshots])
  const owners = new Set([...Object.keys(completed), ...Object.keys(failed)])
  // OCR records bare UIDs even for overseas journals.
  const journalKey = (id: string) =>
    !journals.has(id) && journals.has('oversea:' + id) ? 'oversea:' + id : id
  const sole = bindings.length === 1 && journals.size === 1 ? bindings[0] : undefined
  const anonymousOwner = sole && [...owners].every(id =>
    id === unknownAccount || journalKey(id) === sole) ? sole : unknownAccount
  const groups = new Map<string, { tasks: string[]; failed: string[] }>()
  for (const id of journals) groups.set(id, { tasks: [], failed: [] })
  for (const owner of owners) {
    const id = owner === unknownAccount ? anonymousOwner : journalKey(owner)
    // Unresolved selector logins stay in SQLite until a HUD UID confirms ownership.
    if (id.startsWith('local:')) continue
    const group = groups.get(id) ?? { tasks: [], failed: [] }
    group.tasks.push(...(completed[owner] ?? []))
    group.failed.push(...(failed[owner] ?? []))
    groups.set(id, group)
  }
  for (const group of groups.values()) {
    const done = new Set(group.tasks)
    group.tasks = [...done]
    group.failed = [...new Set(group.failed)].filter(label => !done.has(label))
  }
  return groups
}

export function groupFailedReasons(
  failedReasons: FailureReasons = {},
  completed: Steps = {},
  failed: Steps = {},
  bindings: string[] = [],
  snapshots: string[] = []
) {
  const journals = new Set([...bindings, ...snapshots])
  const owners = new Set([
    ...Object.keys(completed),
    ...Object.keys(failed),
    ...Object.keys(failedReasons),
  ])
  const journalKey = (id: string) =>
    !journals.has(id) && journals.has('oversea:' + id) ? 'oversea:' + id : id
  const sole = bindings.length === 1 && journals.size === 1 ? bindings[0] : undefined
  const anonymousOwner = sole && [...owners].every(id =>
    id === unknownAccount || journalKey(id) === sole) ? sole : unknownAccount
  const doneByAccount = new Map<string, Set<string>>()
  const reasonsByAccount = new Map<string, Record<string, string>>()

  for (const owner of owners) {
    const id = owner === unknownAccount ? anonymousOwner : journalKey(owner)
    if (id.startsWith('local:')) continue
    const done = doneByAccount.get(id) ?? new Set<string>()
    for (const label of completed[owner] ?? []) done.add(label)
    doneByAccount.set(id, done)

    const bucket = reasonsByAccount.get(id) ?? {}
    for (const [label, reason] of Object.entries(failedReasons[owner] ?? {})) {
      if (reason) bucket[label] = reason
    }
    reasonsByAccount.set(id, bucket)
  }

  for (const [id, bucket] of reasonsByAccount.entries()) {
    const done = doneByAccount.get(id)
    if (!done) continue
    for (const label of done) {
      delete bucket[label]
    }
  }
  return reasonsByAccount
}

export function groupStepOrder(
  stepOrder: Steps = {},
  completed: Steps = {},
  failed: Steps = {},
  bindings: string[] = [],
  snapshots: string[] = []
) {
  const journals = new Set([...bindings, ...snapshots])
  const owners = new Set([
    ...Object.keys(completed),
    ...Object.keys(failed),
    ...Object.keys(stepOrder),
  ])
  const journalKey = (id: string) =>
    !journals.has(id) && journals.has('oversea:' + id) ? 'oversea:' + id : id
  const sole = bindings.length === 1 && journals.size === 1 ? bindings[0] : undefined
  const anonymousOwner = sole && [...owners].every(id =>
    id === unknownAccount || journalKey(id) === sole) ? sole : unknownAccount
  const orderByAccount = new Map<string, string[]>()

  for (const owner of owners) {
    const id = owner === unknownAccount ? anonymousOwner : journalKey(owner)
    if (id.startsWith('local:')) continue
    const list = orderByAccount.get(id) ?? []
    for (const label of stepOrder[owner] ?? []) {
      if (!list.includes(label)) list.push(label)
    }
    orderByAccount.set(id, list)
  }
  return orderByAccount
}
