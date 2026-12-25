import { Check, Gift, Play, RefreshCw, RotateCcw, Square } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

import { ScrollCenterLayout } from 'renderer/components/scroll-center-layout'
import { SettingsPageLayout } from 'renderer/components/settings-page-layout'
import { Button } from 'renderer/components/ui/button'
import type { IpcRpcClient } from 'renderer/lib/ipc-rpc'

const TOOL_ID = 'nikki.redeem_codes'

const REGION_OPTIONS = [
  { value: 'auto', label: '自动识别（按看板账号）' },
  { value: 'cn', label: '国服' },
  { value: 'oversea', label: '国际服' },
] as const

type RegionOption = (typeof REGION_OPTIONS)[number]['value']

type RedeemAccountOption = {
  account: string
  label: string
  region: 'cn' | 'oversea'
}

type RedeemCodeStatus = 'pending' | 'redeemed' | 'already_used' | 'expired'

type RedeemCodeItem = {
  code: string
  platform: string
  expires_at: string
  reward: string
  status: RedeemCodeStatus
  claimed: boolean
}

type RedeemCodesListResult = {
  region: 'cn' | 'oversea'
  account: string
  accounts: RedeemAccountOption[]
  items: RedeemCodeItem[]
  error?: string
}

type RedeemCodesPageProps = {
  rpcClient: IpcRpcClient
  sessionId: string | null
  rpcState: 'idle' | 'connecting' | 'open' | 'closed' | 'error'
}

function StatusBadge({ status }: { status: RedeemCodeStatus }) {
  if (status === 'redeemed' || status === 'already_used') {
    return (
      <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
        已领取
      </span>
    )
  }
  if (status === 'expired') {
    return (
      <span className="inline-flex items-center rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-300">
        已失效
      </span>
    )
  }
  return (
    <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
      未领取
    </span>
  )
}

export function RedeemCodesPage({
  rpcClient,
  sessionId,
  rpcState,
}: RedeemCodesPageProps) {
  const [region, setRegion] = useState<RegionOption>('auto')
  const [account, setAccount] = useState('')
  const [accounts, setAccounts] = useState<RedeemAccountOption[]>([])
  const [items, setItems] = useState<RedeemCodeItem[]>([])
  const [resolvedRegion, setResolvedRegion] = useState<'cn' | 'oversea'>('cn')
  const [listError, setListError] = useState('')
  const [loadingList, setLoadingList] = useState(false)
  const [updatingCode, setUpdatingCode] = useState<string | null>(null)
  const [extraCodes, setExtraCodes] = useState('')
  const [runningTaskId, setRunningTaskId] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [stopping, setStopping] = useState(false)

  const loadCodes = useCallback(
    async (refresh = false, targetAccount = account, targetRegion = region) => {
      if (rpcState !== 'open') return
      setLoadingList(true)
      try {
        const res = await rpcClient.sendRequest<RedeemCodesListResult>(
          'redeem_codes.list',
          {
            region: targetRegion,
            account: targetAccount,
            refresh,
          }
        )
        setAccounts(res.accounts ?? [])
        if (!targetAccount && res.account) {
          setAccount(res.account)
        }
        setResolvedRegion(res.region ?? 'cn')
        setItems(res.items ?? [])
        setListError(res.error ?? '')
      } catch {
        setListError('获取当前兑换码列表失败')
      } finally {
        setLoadingList(false)
      }
    },
    [account, region, rpcClient, rpcState]
  )

  useEffect(() => {
    void loadCodes(true, account, region)
    // 进入页面或切换区服时当场拉取一次最新兑换码。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region, rpcState])

  useEffect(() => {
    const offNotification = rpcClient.on('notification', notification => {
      if (notification.method !== 'event.run.status') return
      const params =
        notification.params && typeof notification.params === 'object'
          ? (notification.params as Record<string, unknown>)
          : undefined
      if (params?.source !== 'task' || params.tool_id !== TOOL_ID) return

      const phase = typeof params.phase === 'string' ? params.phase : ''
      if (phase === 'started' || phase === 'running') {
        const taskId =
          typeof params.task_id === 'string' ? params.task_id : null
        if (taskId) setRunningTaskId(taskId)
        setStarting(false)
        setStopping(false)
        return
      }
      if (phase === 'stopping') {
        setStarting(false)
        setStopping(true)
        return
      }
      if (
        phase === 'completed' ||
        phase === 'cancelled' ||
        phase === 'error'
      ) {
        setRunningTaskId(null)
        setStarting(false)
        setStopping(false)
        if (phase === 'completed') {
          void loadCodes(false)
        }
      }
    })
    return offNotification
  }, [loadCodes, rpcClient])

  const handleStart = async () => {
    if (!sessionId || rpcState !== 'open' || starting) return
    setStarting(true)
    try {
      const result = await rpcClient.sendRequest<{ task_id?: string }>(
        'task.run',
        {
          session_id: sessionId,
          tool_id: TOOL_ID,
          input: {
            account,
            region,
            extra_codes: extraCodes,
          },
        }
      )
      const taskId =
        typeof result?.task_id === 'string' ? result.task_id : null
      if (taskId) setRunningTaskId(taskId)
    } catch {
      toast.error('启动兑换码领取失败，请确认游戏已启动')
    } finally {
      setStarting(false)
    }
  }

  const handleStop = async () => {
    if (!runningTaskId || stopping) return
    setStopping(true)
    try {
      await rpcClient.sendRequest('task.stop', { task_id: runningTaskId })
    } catch {
      setStopping(false)
      toast.error('停止兑换码领取失败，请稍后重试')
    }
  }

  const handleToggleClaimed = async (item: RedeemCodeItem) => {
    if (!account || rpcState !== 'open' || updatingCode) return
    const nextClaimed = !item.claimed
    setUpdatingCode(item.code)
    try {
      const res = await rpcClient.sendRequest<{
        ok: boolean
        claimed: boolean
        status: RedeemCodeStatus
      }>('redeem_codes.set_claimed', {
        account,
        code: item.code,
        claimed: nextClaimed,
      })
      if (res.ok) {
        setItems(prev =>
          prev.map(entry =>
            entry.code === item.code
              ? { ...entry, claimed: res.claimed, status: res.status }
              : entry
          )
        )
      }
    } catch {
      toast.error('更新兑换码状态失败')
    } finally {
      setUpdatingCode(null)
    }
  }

  const backendReady = rpcState === 'open' && Boolean(sessionId)
  const running = Boolean(runningTaskId)
  const claimedCount = items.filter(item => item.claimed).length
  const pendingCount = items.filter(item => item.status === 'pending').length

  return (
    <ScrollCenterLayout
      innerClassName="flex min-h-0 flex-1 flex-col gap-6 px-6 py-8 lg:px-10"
      scrollOuter
    >
      <SettingsPageLayout
        className="mx-auto w-full max-w-5xl"
        title="兑换码领取"
        description="自动同步国服（B 站 Wiki）与国际服（GachaFeed）有效兑换码并在游戏设置中依次兑换，支持查看与手动修改各账号领取状态"
      >
        <div className="grid gap-6">
          <section className="overflow-hidden rounded-3xl border border-pink-100 bg-gradient-to-br from-pink-50 via-white to-amber-50 p-6 shadow-sm dark:border-pink-900/40 dark:from-pink-950/30 dark:via-slate-950 dark:to-amber-950/30">
            <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-4">
                <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-pink-100 text-pink-600 dark:bg-pink-500/15 dark:text-pink-300">
                  <Gift className="size-6" />
                </span>
                <div>
                  <h2 className="font-semibold text-slate-900 dark:text-slate-100">
                    {running ? '正在同步并兑换' : '一键领取兑换码'}
                  </h2>
                  <p className="mt-1 max-w-xl text-sm leading-6 text-slate-600 dark:text-slate-300">
                    自动打开游戏「设置 → 其他 → 兑换码」依次输入当前区服未领取的兑换码；无新兑换码时将直接跳过。
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-3">
                {running ? (
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={stopping}
                    onClick={handleStop}
                  >
                    <Square className="size-4" />
                    {stopping ? '正在停止...' : '停止'}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    disabled={!backendReady || starting}
                    onClick={handleStart}
                  >
                    <Play className="size-4" />
                    {starting ? '正在启动...' : '开始领取'}
                  </Button>
                )}
              </div>
            </div>

            <div className="mt-6 grid gap-4 border-t border-pink-100/80 pt-5 sm:grid-cols-3 dark:border-pink-900/30">
              <label className="grid gap-1.5 text-sm">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  区服选择
                </span>
                <select
                  value={region}
                  disabled={running}
                  onChange={e => setRegion(e.target.value as RegionOption)}
                  className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-pink-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {REGION_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid gap-1.5 text-sm">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  记录账号
                </span>
                <select
                  value={account}
                  disabled={running || accounts.length === 0}
                  onChange={e => {
                    const nextAccount = e.target.value
                    setAccount(nextAccount)
                    void loadCodes(false, nextAccount, region)
                  }}
                  className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-pink-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {accounts.length === 0 ? (
                    <option value="">默认账号</option>
                  ) : (
                    accounts.map(acc => (
                      <option key={acc.account} value={acc.account}>
                        {acc.label}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label className="grid gap-1.5 text-sm">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  补充兑换码（可选）
                </span>
                <input
                  type="text"
                  value={extraCodes}
                  disabled={running}
                  onChange={e => setExtraCodes(e.target.value)}
                  placeholder="空格、逗号或分号分隔"
                  className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-pink-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>
            </div>
          </section>

          <section className="rounded-3xl border border-slate-200/80 bg-white/90 p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  当前有效兑换码（{resolvedRegion === 'oversea' ? '国际服' : '国服'}）
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  共 {items.length} 个 · 未领取 {pendingCount} 个 · 已领取 {claimedCount} 个
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={rpcState !== 'open' || loadingList}
                onClick={() => void loadCodes(true)}
              >
                <RefreshCw
                  className={`size-3.5 ${loadingList ? 'animate-spin' : ''}`}
                />
                {loadingList ? '刷新中...' : '刷新列表'}
              </Button>
            </div>

            {listError ? (
              <p className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-600 dark:bg-rose-500/10 dark:text-rose-300">
                {listError}
              </p>
            ) : null}

            {items.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
                {loadingList ? '正在同步公开兑换码...' : '暂无可用的公开兑换码'}
              </div>
            ) : (
              <div className="mt-4 divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-100 dark:divide-slate-800 dark:border-slate-800">
                {items.map(item => (
                  <div
                    key={item.code}
                    className="flex flex-wrap items-center justify-between gap-3 bg-white/70 px-4 py-3 dark:bg-slate-950/30"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-sm font-semibold text-slate-900 dark:bg-slate-800 dark:text-slate-100">
                          {item.code}
                        </code>
                        <StatusBadge status={item.status} />
                        <span className="text-xs text-slate-400">
                          {item.platform}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span>
                          有效期：{item.expires_at || '未标明'}
                        </span>
                        {item.reward ? <span>奖励：{item.reward}</span> : null}
                      </div>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant={item.claimed ? 'outline' : 'secondary'}
                      disabled={updatingCode === item.code || rpcState !== 'open'}
                      onClick={() => void handleToggleClaimed(item)}
                    >
                      {item.claimed ? (
                        <>
                          <RotateCcw className="size-3.5" />
                          标记未领
                        </>
                      ) : (
                        <>
                          <Check className="size-3.5" />
                          标记已领
                        </>
                      )}
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </SettingsPageLayout>
    </ScrollCenterLayout>
  )
}
