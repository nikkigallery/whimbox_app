import { groupDailyHistory, groupFailedReasons, groupStepOrder } from 'renderer/lib/daily-history'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ScrollCenterLayout } from 'renderer/components/scroll-center-layout'
import {
  JournalSparkles,
  type SparkleSuit,
} from 'renderer/components/journal-sparkles'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from 'renderer/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from 'renderer/components/ui/dialog'
import {
  CalendarCheck,
  CheckCircle2,
  Flower2,
  Globe2,
  MapPin,
  RefreshCw,
  Square,
  XCircle,
  Zap,
} from 'lucide-react'
import { Button } from 'renderer/components/ui/button'
import type { IpcRpcClient } from 'renderer/lib/ipc-rpc'
import { toast } from 'sonner'

type Role = {
  accountKey?: string
  wishTimezone?: string
  uid: string
  avatar?: string
  digStatus?: string
  dig?: number | null
  name: string
  clothes: number | null
  sparkles: number | null
  energy: number | null
  wishes: number | null
  asOf: number | null
  synced: string
}
const accountKey = (role: Role) => role.accountKey || role.uid
const maskUid = (uid: string) => uid.slice(0, 2) + '*'.repeat(uid.slice(2, 5).length) + uid.slice(5)

function displayWishes(role?: Role) {
  if (!role?.wishTimezone || !role.asOf || role.wishes == null)
    return role?.wishes
  const clock = new Intl.DateTimeFormat('en-CA', {
    timeZone: role.wishTimezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  })
  const local = (at: number) => {
    const fields = Object.fromEntries(
      clock.formatToParts(at).map(p => [p.type, p.value])
    )
    return fields.year + fields.month + fields.day + fields.hour
  }
  const now = local(Date.now()),
    reset = now.slice(0, 8) + '04'
  return local(role.asOf * 1000) < reset && now >= reset ? 0 : role.wishes
}

type PathRunRecord = {
  id: number
  path_name: string
  status: 'success' | 'failed' | 'stopped' | string
  message: string
  finished_at: string
}

type Model = {
  roles: Role[]
  day: string
  completed: Record<string, string[]>
  failed?: Record<string, string[]>
  failed_reasons?: Record<string, Record<string, string>>
  step_order?: Record<string, string[]>
  path_runs?: PathRunRecord[]
  busy: boolean
}
type Props = {
  rpcClient: IpcRpcClient
  rpcState: string
  sessionId: string | null
}
const panel =
  'rounded-2xl border border-slate-200/70 bg-white p-5 dark:border-slate-700 dark:bg-slate-900'
const selectionKey = 'dashboard.viewed-account'

export function HomePage({ rpcClient, rpcState, sessionId }: Props) {
  const [data, setData] = useState<Model | null>(null)
  const [recordTab, setRecordTab] = useState<'one_dragon' | 'path'>('one_dragon')
  const [selected, select] = useState(
    () => localStorage.getItem(selectionKey) || ''
  )
  const [regionPicker, setRegionPicker] = useState(false)
  const [loading, setLoading] = useState(false)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const [accounts, setAccounts] = useState<{
    uids: string[]
    problems: Record<string, string>
  }>({ uids: [], problems: {} })
  const [detail, setDetail] = useState<{
    uid: string
    suits: SparkleSuit[]
  } | null>(null)
  const serial = useRef(0)
  const refresh = useCallback(async () => {
    const ticket = ++serial.current
    try {
      const [next, auth] = await Promise.all([
        rpcClient.sendRequest<Model>('dashboard.get', {}),
        window.App.journal.accounts(),
      ])
      if (ticket === serial.current) {
        setData(next)
        setAccounts(auth)
        setError('')
      }
    } catch {
      if (ticket === serial.current)
        setError('未能读取看板，请确认后端已更新并正在运行。')
    }
  }, [rpcClient])
  useEffect(() => {
    if (rpcState !== 'open') return
    void refresh()
    const offJournal = window.App.journal.onChanged(refresh)
    const off = rpcClient.on('notification', n => {
      if (
        n.method === 'event.run.status' ||
        n.method === 'event.dashboard.changed'
      )
        void refresh()
    })
    const timer = setInterval(() => {
      if (!document.hidden) void refresh()
    }, 60000)
    window.addEventListener('focus', refresh)
    return () => {
      ++serial.current
      offJournal()
      off()
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [rpcClient, rpcState, refresh])
  const choose = (id: string) => {
    select(id)
    localStorage.setItem(selectionKey, id)
  }
  const histories = groupDailyHistory(data?.completed, data?.failed, accounts.uids, data?.roles.map(accountKey))
  const reasonsMap = groupFailedReasons(data?.failed_reasons, data?.completed, data?.failed, accounts.uids, data?.roles.map(accountKey))
  const orderMap = groupStepOrder(data?.step_order, data?.completed, data?.failed, accounts.uids, data?.roles.map(accountKey))
  const ids = [...histories.keys()]
  const current = ids.includes(selected) ? selected : ids[0] || ''
  const signedIn = accounts.uids.includes(current)
  const role = data?.roles.find(r => accountKey(r) === current)
  useEffect(() => {
    let alive = true
    if (role && rpcState === 'open')
      rpcClient
        .sendRequest<SparkleSuit[]>('dashboard.sparkles', { uid: current })
        .then(suits => {
          if (alive) setDetail({ uid: current, suits })
        })
        .catch(() => {
          if (alive) setDetail(null)
        })
    return () => {
      alive = false
    }
  }, [current, role?.synced, rpcState, rpcClient])
  const logout = async () => {
    setLoading(true)
    try {
      await window.App.journal.logout(current)
      await refresh()
      toast.success('已退出该账号，保留本地任务记录')
    } catch {
      toast.error('退出失败，请重试')
    } finally {
      setLoading(false)
    }
  }
  const nameOf = (id: string) => {
    const r = data?.roles.find(r => accountKey(r) === id)
    return r
      ? r.name !== r.uid
        ? r.name
        : '搭配师'
      : /^\d+$/.test(id) ? `uid · ${maskUid(id)}` : 'uid'
  }
  const sync = async (refreshUid?: string, region?: 'cn' | 'oversea') => {
    if (!refreshUid && !region) {
      setRegionPicker(true)
      return
    }
    setLoading(true)
    try {
      if (!refreshUid || !(await window.App.journal.refresh(refreshUid))) {
        const { uid } = await window.App.journal.login(refreshUid, region)
        choose(uid)
      }
      await refresh()
      toast.success('已保存该角色的手账快照')
    } catch (e) {
      toast.error(
        e instanceof Error
          ? e.message
          : '手账同步失败，请重新登录并同步游戏数据'
      )
    } finally {
      setLoading(false)
    }
  }
  const run = async () => {
    if (!sessionId || starting) return
    setStarting(true)
    try {
      await rpcClient.sendRequest('task.run', {
        session_id: sessionId,
        tool_id: 'nikki.all_in_one',
        input: {},
      })
      await refresh()
    } catch {
      toast.error('无法启动一条龙，请确认后端已连接且没有其他任务正在运行。')
    } finally {
      setStarting(false)
    }
  }
  const { tasks, failed } = histories.get(current) ?? { tasks: [], failed: [] }
  const currentReasons = reasonsMap.get(current) ?? {}
  const currentOrder = orderMap.get(current) ?? []
  const orderIndex = new Map(currentOrder.map((label, idx) => [label, idx]))
  const energyPrefix = '体力分配 · '
  const isEnergyEntry = (label: string) =>
    label === '体力分配' || label.startsWith(energyPrefix)

  type StepRecord = {
    label: string
    status: 'success' | 'failed'
    reason?: string
  }

  const allStepRecords: StepRecord[] = [
    ...tasks.map((label): StepRecord => ({ label, status: 'success' })),
    ...failed.map((label): StepRecord => ({
      label,
      status: 'failed',
      reason: currentReasons[label],
    })),
  ].sort((a, b) => {
    const idxA = orderIndex.get(a.label) ?? Number.MAX_SAFE_INTEGER
    const idxB = orderIndex.get(b.label) ?? Number.MAX_SAFE_INTEGER
    return idxA - idxB
  })
  const energyRecords = allStepRecords.filter(item => isEnergyEntry(item.label))
  const generalRecords = allStepRecords.filter(item => !isEnergyEntry(item.label))
  const energySuccessCount = energyRecords.filter(item => item.status === 'success').length
  const wishes = displayWishes(role)
  const minutes = (350 - (role?.energy ?? 350)) * 5
  const recovery =
    minutes > 0
      ? '剩余' +
        Math.floor(minutes / 60) +
        ':' +
        String(minutes % 60).padStart(2, '0') +
        '恢复满格！'
      : '已恢复满格'
  const rows = [
    ['体力', role?.energy, '/ 350', recovery],
    ['朝夕心愿', wishes, '/ 500', wishes === 500 ? '已完成' : '未完成'],
    ['美鸭梨挖掘', role?.dig, '/ 4', role?.digStatus],
  ] as const
  return (
    <ScrollCenterLayout innerClassName="flex max-w-5xl flex-col gap-5 px-8 py-7">
      <Dialog open={regionPicker} onOpenChange={setRegionPicker}>
        <DialogContent className="max-w-sm rounded-2xl p-6">
          <DialogHeader>
            <DialogTitle>登录美鸭梨</DialogTitle>
            <DialogDescription>选择游戏账号所在的区服</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                { id: 'cn', label: '国服 / B服', Icon: Flower2 },
                { id: 'oversea', label: '国际服', Icon: Globe2 },
              ] as const
            ).map(({ id, label, Icon }) => (
              <Button
                key={id}
                variant="outline"
                className="h-auto flex-col gap-2 rounded-xl py-4 hover:border-pink-400"
                onClick={() => {
                  setRegionPicker(false)
                  void sync(undefined, id)
                }}
              >
                <Icon className="size-5 text-pink-400" aria-hidden="true" />
                {label}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="mt-1 text-2xl font-bold">奇想盒看板</h1>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <Select
            value={current || undefined}
            disabled={!ids.length || loading}
            onValueChange={v => (v === '__login__' ? void sync() : choose(v))}
          >
            <SelectTrigger
              aria-label="切换看板账号"
              className="max-w-64 rounded-xl"
            >
              <SelectValue placeholder="尚无账号" />
            </SelectTrigger>
            <SelectContent>
              {ids.map(id => (
                <SelectItem key={id} value={id}>
                  {nameOf(id)}
                </SelectItem>
              ))}
              {signedIn && (
                <SelectItem value="__login__">登录其他美鸭梨账号…</SelectItem>
              )}
            </SelectContent>
          </Select>
          <Button
            className="rounded-xl bg-pink-400 text-white shadow-sm transition hover:bg-pink-500"
            disabled={
              !sessionId ||
              rpcState !== 'open' ||
              !data ||
              data.busy ||
              starting
            }
            onClick={run}
          >
            {data?.busy ? '任务运行中' : '开始一条龙'}
          </Button>
        </div>
      </header>
      {(error || rpcState !== 'open') && (
        <p role="status">
          {rpcState === 'open' ? error : '正在等待奇想盒后端连接…'}
        </p>
      )}
      <div className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-pink-100 text-lg font-bold text-pink-700">
              {role ? (
                <img
                  src={
                    role.avatar ||
                    'https://assets.papegames.com/nikkiweb/infinitynikki/infinitynikki-map/img/d7ad37bbbb3febf958d8.png'
                  }
                  className="size-full object-cover"
                  alt="角色头像"
                />
              ) : (
                '搭'
              )}
            </span>
            <span>
              <span className="flex items-center gap-2">
                <strong>{role?.name && role.name !== role.uid ? role.name : '搭配师'}</strong>
                {signedIn && (
                  <Button
                    aria-label="刷新当前账号"
                    title="刷新当前账号"
                    variant="ghost"
                    className="h-6 w-8 rounded-full bg-pink-50 p-0 text-pink-600"
                    disabled={loading || rpcState !== 'open'}
                    onClick={() => void sync(current)}
                  >
                    <RefreshCw
                      className={'size-3.5 ' + (loading ? 'animate-spin' : '')}
                    />
                  </Button>
                )}
              </span>
              <small>搭配师编号：{role?.uid ? maskUid(role.uid) : /^\d+$/.test(current) ? maskUid(current) : '—'}</small>
            </span>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={loading || rpcState !== 'open'}
              onClick={signedIn ? logout : () => void sync()}
            >
              {signedIn ? '退出登录' : '登录美鸭梨'}
            </Button>
          </div>
        </div>
        {role && !accounts.uids.includes(current) && (
          <p className="mt-2 text-sm text-amber-600">
            此账号仅有历史快照，重新登录后可自动同步。
          </p>
        )}
        {accounts.problems[current] && (
          <p className="mt-2 text-sm text-amber-600">
            {accounts.problems[current]}（保留上次快照）
          </p>
        )}
      </div>
      <section className={panel}>
        <h2 className="font-semibold">日常统计</h2>
        <div className="mt-3 grid grid-cols-3 gap-3">
          {rows.map(([name, value, unit, status]) => (
            <div key={name} className={panel}>
              <p className="text-sm text-slate-500">{name}</p>
              <p className="mt-2 text-2xl font-semibold">
                {value ?? '—'}{' '}
                <small className="text-xs font-normal text-slate-500">
                  {value != null ? unit : '尚无数据'}
                </small>
              </p>
              {value != null && status && (
                <p className="mt-1 text-xs text-slate-500">{status}</p>
              )}
            </div>
          ))}
        </div>
        <section className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          {(() => {
            const pathRuns = data?.path_runs ?? []
            const pathSuccessCount = pathRuns.filter(r => r.status === 'success').length
            const pathFailedCount = pathRuns.filter(r => r.status === 'failed').length
            const pathStoppedCount = pathRuns.filter(r => r.status === 'stopped').length
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setRecordTab('one_dragon')}
                        className={
                          recordTab === 'one_dragon'
                            ? 'inline-flex items-center gap-1.5 rounded-md bg-white px-2.5 py-1 text-sm font-semibold text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                            : 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                        }
                      >
                        <CalendarCheck size={16} className="text-pink-500" />
                        <span>今日一条龙记录</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRecordTab('path')}
                        className={
                          recordTab === 'path'
                            ? 'inline-flex items-center gap-1.5 rounded-md bg-white px-2.5 py-1 text-sm font-semibold text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                            : 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                        }
                      >
                        <MapPin size={16} className="text-pink-500" />
                        <span>今日跑图记录</span>
                        {pathRuns.length > 0 ? (
                          <span className="rounded-full bg-pink-100 px-1.5 py-0 text-[11px] font-medium text-pink-700 dark:bg-pink-500/20 dark:text-pink-300">
                            {pathRuns.length}
                          </span>
                        ) : null}
                      </button>
                    </div>
                    {data?.day ? (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-normal text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        {data.day}
                      </span>
                    ) : null}
                  </div>
                  {recordTab === 'one_dragon' && allStepRecords.length > 0 ? (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                        已完成 {tasks.length}
                      </span>
                      {failed.length > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                          未完成 {failed.length}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  {recordTab === 'path' && pathRuns.length > 0 ? (
                    <div className="flex items-center gap-2 text-xs">
                      {pathSuccessCount > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                          已完成 {pathSuccessCount}
                        </span>
                      ) : null}
                      {pathFailedCount > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                          失败 {pathFailedCount}
                        </span>
                      ) : null}
                      {pathStoppedCount > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          已停止 {pathStoppedCount}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {recordTab === 'path' ? (
                  pathRuns.length > 0 ? (
                    <div className="mt-3.5 flex flex-col gap-2.5">
                      {pathRuns.map(runItem => {
                        const isSuccess = runItem.status === 'success'
                        const isStopped = runItem.status === 'stopped'
                        return (
                          <div
                            key={runItem.id}
                            className={
                              isSuccess
                                ? 'flex items-start justify-between gap-2.5 rounded-xl border border-emerald-200/70 bg-emerald-50/40 px-3.5 py-2.5 dark:border-emerald-800/50 dark:bg-emerald-500/10'
                                : isStopped
                                  ? 'flex items-start justify-between gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5 dark:border-slate-700/70 dark:bg-slate-800/40'
                                  : 'flex items-start justify-between gap-2.5 rounded-xl border border-rose-200/80 bg-rose-50/50 px-3.5 py-2.5 dark:border-rose-800/60 dark:bg-rose-500/10'
                            }
                          >
                            <div className="flex min-w-0 items-start gap-2.5">
                              {isSuccess ? (
                                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                              ) : isStopped ? (
                                <Square className="mt-0.5 size-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                              ) : (
                                <XCircle className="mt-0.5 size-4 shrink-0 text-rose-500 dark:text-rose-400" />
                              )}
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="break-words text-sm font-medium text-slate-800 dark:text-slate-100">
                                    {runItem.path_name}
                                  </p>
                                  <span className="text-xs text-slate-400 dark:text-slate-500">
                                    {runItem.finished_at}
                                  </span>
                                </div>
                                {runItem.message ? (
                                  <p
                                    className={
                                      isSuccess
                                        ? 'mt-1 break-words text-xs leading-relaxed text-slate-600 dark:text-slate-300'
                                        : isStopped
                                          ? 'mt-1 break-words text-xs leading-relaxed text-slate-500 dark:text-slate-400'
                                          : 'mt-1 break-words text-xs leading-relaxed text-rose-600 dark:text-rose-300'
                                    }
                                  >
                                    {runItem.message}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                            <span
                              className={
                                isSuccess
                                  ? 'shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                  : isStopped
                                    ? 'shrink-0 rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                                    : 'shrink-0 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                              }
                            >
                              {isSuccess ? '已完成' : isStopped ? '已停止' : '失败'}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <p className="mt-3 text-sm text-slate-500">
                      今天还没有跑图记录。
                    </p>
                  )
                ) : allStepRecords.length > 0 ? (
            <div className="mt-3.5 flex flex-col gap-3.5">
              {generalRecords.length > 0 ? (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {generalRecords.map(item => {
                    const ok = item.status === 'success'
                    return (
                      <div
                        key={`${item.status}:${item.label}`}
                        className={
                          ok
                            ? 'flex items-start justify-between gap-2.5 rounded-xl border border-emerald-200/70 bg-emerald-50/40 px-3.5 py-2.5 dark:border-emerald-800/50 dark:bg-emerald-500/10'
                            : 'flex items-start justify-between gap-2.5 rounded-xl border border-rose-200/80 bg-rose-50/50 px-3.5 py-2.5 dark:border-rose-800/60 dark:bg-rose-500/10'
                        }
                      >
                        <div className="flex min-w-0 items-start gap-2.5">
                          {ok ? (
                            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <XCircle className="mt-0.5 size-4 shrink-0 text-rose-500 dark:text-rose-400" />
                          )}
                          <div className="min-w-0">
                            <p className="break-words text-sm font-medium text-slate-800 dark:text-slate-100">
                              {item.label}
                            </p>
                            {!ok && item.reason ? (
                              <p className="mt-1 break-words text-xs leading-relaxed text-rose-600 dark:text-rose-300">
                                原因：{item.reason}
                              </p>
                            ) : null}
                          </div>
                        </div>
                        <span
                          className={
                            ok
                              ? 'shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                              : 'shrink-0 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                          }
                        >
                          {ok ? '已完成' : '未完成'}
                        </span>
                      </div>
                    )
                  })}
                </div>
              ) : null}

              {energyRecords.length > 0 ? (
                <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50/60 dark:border-slate-700/80 dark:bg-slate-800/40">
                  <div className="flex items-center justify-between border-b border-slate-200/70 px-3.5 py-2.5 dark:border-slate-700/70">
                    <span className="flex items-center gap-1.5 text-sm font-medium text-slate-800 dark:text-slate-100">
                      <Zap className="size-4 text-amber-500" />
                      体力分配明细
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      成功 {energySuccessCount} / 共 {energyRecords.length} 项
                    </span>
                  </div>
                  <ol className="divide-y divide-slate-200/60 dark:divide-slate-700/60">
                    {energyRecords.map((item, idx) => {
                      const ok = item.status === 'success'
                      const rawTitle = item.label.startsWith(energyPrefix)
                        ? item.label.slice(energyPrefix.length)
                        : item.label
                      const isBonus = rawTitle.startsWith('双倍 · ')
                      const displayTitle = isBonus
                        ? rawTitle.slice('双倍 · '.length)
                        : rawTitle
                      return (
                        <li
                          key={`${item.status}:${item.label}`}
                          className="flex items-start justify-between gap-3 px-3.5 py-2.5"
                        >
                          <div className="flex min-w-0 items-start gap-2.5">
                            <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-slate-200/80 text-[11px] font-semibold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {isBonus ? (
                                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                                    双倍优先
                                  </span>
                                ) : null}
                                <span className="break-words text-sm text-slate-800 dark:text-slate-100">
                                  {displayTitle}
                                </span>
                              </div>
                              {!ok && item.reason ? (
                                <p className="mt-1 break-words text-xs leading-relaxed text-rose-600 dark:text-rose-300">
                                  原因：{item.reason}
                                </p>
                              ) : null}
                            </div>
                          </div>
                          <span
                            className={
                              ok
                                ? 'inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                : 'inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                            }
                          >
                            {ok ? (
                              <CheckCircle2 className="size-3" />
                            ) : (
                              <XCircle className="size-3" />
                            )}
                            {ok ? '成功' : '失败'}
                          </span>
                        </li>
                      )
                    })}
                  </ol>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-500">
              今天还没有该账号的执行记录。
            </p>
          )}
              </>
            )
          })()}
        </section>
      </section>
      <section className={panel}>
        <h2 className="font-semibold">服饰统计</h2>
        <p className="mt-3 text-sm text-slate-500">
          已拥有服饰：{role?.clothes ?? '—'} 件
        </p>
      </section>
      <section className={panel}>
        <JournalSparkles
          key={current}
          suits={detail?.uid === current ? detail.suits : []}
        />
      </section>
    </ScrollCenterLayout>
  )
}
