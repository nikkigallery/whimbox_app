import { Bot, Clock, Coins, RefreshCw, Square, Play, TimerReset } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'

import { ScrollCenterLayout } from 'renderer/components/scroll-center-layout'
import { SettingsPageLayout } from 'renderer/components/settings-page-layout'
import { Button } from 'renderer/components/ui/button'
import { Checkbox } from 'renderer/components/ui/checkbox'
import { Input } from 'renderer/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from 'renderer/components/ui/select'
import type { IpcRpcClient } from 'renderer/lib/ipc-rpc'

const TOOL_ID = 'nikki.shuttle_adventure'

type BgStatus = {
  running: boolean
  phase: string
  round: number
  max_rounds: number
  elapsed_sec: number
  eta_sec: number
  avg_sec_per_round: number
  eta_source: 'nominal' | 'calibrating' | 'calibrated' | 'calibrated_scaled'
  sample_rounds: number
  failed_rounds: number
  calibrating: boolean
  calibration_target: number
  calibration_at: string | null
  calibration_delay_scale: number | null
  remaining_rounds: number
  pplug_gain: number
  pplug_fee: number
  pplug_net: number
  estimated_pplug: number
  hwnd: number
  pid: number
  dry_run: boolean
}

type BindingInfo = {
  pid: number | null
  server: string | null
  title: string | null
  alive: boolean
}

type BackgroundMinigamePageProps = {
  rpcClient: IpcRpcClient
  sessionId: string | null
  rpcState: 'idle' | 'connecting' | 'open' | 'closed' | 'error'
}

const PHASE_LABELS: Record<string, string> = {
  IDLE: '空闲',
  SEEK_F: '按 F 等待转场',
  WAIT_BLACK_END: '等待黑屏结束',
  OPTIMAL: '执行小游戏序列',
  WAIT_NEXT_BLACK: '等待本轮结束',
}

const ENDING_OPTIONS = [
  { value: 'none', label: '无操作（保持游戏打开）' },
  { value: 'minimize', label: '最小化游戏窗口' },
  { value: 'close_game', label: '关闭游戏' },
  { value: 'shutdown', label: '60 秒后关闭电脑' },
] as const

const IN_GAME_OPTIONS = [
  { value: 'none', label: '无操作' },
  { value: 'bag', label: '按 B 打开背包' },
  { value: 'map', label: '按 M 打开地图' },
] as const

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '--'
  const total = Math.round(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hours > 0) return `${hours}小时${minutes}分${secs}秒`
  return `${minutes}分${secs}秒`
}

function formatNumber(value: number): string {
  return Number.isFinite(value) ? Math.round(value).toLocaleString('zh-CN') : '--'
}

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}

export function BackgroundMinigamePage({
  rpcClient,
  sessionId,
  rpcState,
}: BackgroundMinigamePageProps) {
  const [status, setStatus] = useState<BgStatus | null>(null)
  const [binding, setBinding] = useState<BindingInfo | null>(null)
  const [taskId, setTaskId] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [logs, setLogs] = useState<string[]>([])

  const [maxRounds, setMaxRounds] = useState('240')
  const [endingAction, setEndingAction] = useState<string>('none')
  const [inGameAction, setInGameAction] = useState<string>('none')
  const [dryRun, setDryRun] = useState(false)
  const [cursorGuard, setCursorGuard] = useState(true)
  const [allowShutdown, setAllowShutdown] = useState(false)

  const backendReady = rpcState === 'open' && Boolean(sessionId)
  const running = Boolean(status?.running) || Boolean(taskId)

  const pullBinding = useCallback(() => {
    rpcClient
      .sendRequest<BindingInfo>('handle.get_binding', {})
      .then(result => setBinding(result ?? null))
      .catch(err => toast.error('读取绑定状态失败：' + errorText(err)))
  }, [rpcClient])

  useEffect(() => {
    if (!backendReady) {
      setBinding(null)
      setStatus(null)
      return
    }
    pullBinding()
    const timer = window.setInterval(() => {
      rpcClient
        .sendRequest<BgStatus>('bg.status', {})
        .then(result => setStatus(result ?? null))
        .catch(() => undefined)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [backendReady, pullBinding, rpcClient])

  useEffect(() => {
    const off = rpcClient.on('notification', notification => {
      if (notification.method === 'event.game_instances_changed') {
        const params = notification.params as { binding?: BindingInfo } | undefined
        if (params?.binding) setBinding(params.binding)
      }
      if (notification.method === 'event.run.status') {
        const params = notification.params as Record<string, unknown> | undefined
        if (params?.source !== 'task' || params.tool_id !== TOOL_ID) return
        const id = typeof params.task_id === 'string' ? params.task_id : null
        if (params.phase === 'started' || params.phase === 'running') setTaskId(id)
        if (
          params.phase === 'completed' ||
          params.phase === 'cancelled' ||
          params.phase === 'error'
        ) {
          setTaskId(null)
          pullBinding()
        }
      }
      if (notification.method === 'event.run.log') {
        const params = notification.params as Record<string, unknown> | undefined
        if (params?.source !== 'task') return
        const message = typeof params.message === 'string' ? params.message : ''
        if (!message) return
        setLogs(previous => [...previous.slice(-19), message])
      }
    })
    return off
  }, [pullBinding, rpcClient])

  // Idle status reports max_rounds=0; use the input-box value so the ETA is
  // predicted from the requested round count BEFORE the task starts.
  const plannedRounds = Number.parseInt(maxRounds, 10) || 0
  const etaLabel = useMemo(() => {
    const idle = !status?.running
    const rounds = idle ? plannedRounds : status?.max_rounds ?? 0
    const avg = status?.avg_sec_per_round || 28.2
    const eta = idle ? Math.max(0, avg * rounds) : status?.eta_sec ?? 0
    const prefix = formatDuration(eta)
    if (!rounds) return '--（先填循环次数）'
    if (status?.eta_source === 'calibrated') {
      return `${prefix}（实测 ${avg}s/轮 × ${rounds}${idle ? '，待启动' : ' − 已用'}）`
    }
    if (status?.eta_source === 'calibrated_scaled') {
      return `${prefix}（校准值按延时缩放，${avg}s/轮 × ${rounds}）`
    }
    if (status?.eta_source === 'calibrating') {
      return `${prefix}（校准中 ${status.round}/${status.calibration_target} 轮，暂用标称 ${avg}s/轮）`
    }
    return `${prefix}（按 ${avg}s/轮 × ${rounds}${idle ? '，待启动' : '估算'}）`
  }, [status, plannedRounds])

  const handleStart = async () => {
    if (!backendReady || starting || running) return
    if (!binding?.alive) {
      toast.error('请先在顶栏绑定游戏客户端，再启动后台挂机')
      return
    }
    const rounds = Number.parseInt(maxRounds, 10)
    if (!Number.isInteger(rounds) || rounds < 1 || rounds > 267) {
      toast.error('循环次数需在 1 到 267 之间')
      return
    }
    setStarting(true)
    setLogs([])
    try {
      const result = await rpcClient.sendRequest<{ task_id?: string }>('task.run', {
        session_id: sessionId,
        tool_id: TOOL_ID,
        input: {
          max_rounds: rounds,
          ending_action: endingAction,
          in_game_action: inGameAction,
          dry_run: dryRun,
          cursor_guard: cursorGuard,
          allow_shutdown: endingAction === 'shutdown' && allowShutdown,
        },
      })
      if (typeof result?.task_id === 'string') setTaskId(result.task_id)
      toast.success('后台挂机已启动，游戏窗口即使被遮挡也能运行')
    } catch (err) {
      toast.error('启动失败：' + errorText(err))
    } finally {
      setStarting(false)
    }
  }

  const handleCalibrate = async () => {
    if (!backendReady || starting || running) return
    if (!binding?.alive) {
      toast.error('请先在顶栏绑定游戏客户端，再执行耗时校准')
      return
    }
    setStarting(true)
    setLogs([])
    try {
      const result = await rpcClient.sendRequest<{ task_id?: string }>('task.run', {
        session_id: sessionId,
        tool_id: 'nikki.shuttle_adventure_calibrate',
        input: {
          calibration_rounds: 8,
          cursor_guard: cursorGuard,
        },
      })
      if (typeof result?.task_id === 'string') setTaskId(result.task_id)
      toast.success('耗时校准已启动：真实跑 8 轮小游戏，完成后自动保存实测单轮耗时')
    } catch (err) {
      toast.error('校准启动失败：' + errorText(err))
    } finally {
      setStarting(false)
    }
  }

  const handleStop = async () => {
    if (!taskId || stopping) return
    setStopping(true)
    try {
      await rpcClient.sendRequest('task.stop', { task_id: taskId })
      setTaskId(null)
    } catch (err) {
      toast.error('停止失败：' + errorText(err))
    } finally {
      setStopping(false)
    }
  }

  const progressPercent =
    status && status.max_rounds > 0
      ? Math.min(100, (status.round / status.max_rounds) * 100)
      : 0

  return (
    <ScrollCenterLayout innerClassName="flex min-h-0 flex-1 flex-col gap-6 px-6 py-8 lg:px-10">
      <SettingsPageLayout
        title="后台挂机 · 穿梭大冒险"
        description="真后台运行：游戏窗口被遮挡、非前台也能继续；需要先在顶栏绑定客户端"
        scrollable={false}
      >
        <section className="rounded-2xl border border-pink-100 bg-white p-5 shadow-sm dark:border-pink-900/40 dark:bg-slate-900/60">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-xl bg-pink-50 text-pink-500 dark:bg-pink-500/15 dark:text-pink-300">
                <Bot className="size-5" />
              </span>
              <div>
                <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                  {binding?.alive
                    ? `已绑定：${binding.server ?? '未知区服'} · PID ${binding.pid}`
                    : '尚未绑定游戏客户端'}
                </p>
                <p className="mt-0.5 text-xs text-slate-400">
                  {binding?.alive
                    ? (binding.title ?? '游戏窗口运行中')
                    : '请在页面顶部顶栏选择区服与实例'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={pullBinding} disabled={!backendReady}>
                <RefreshCw className="size-4" />
                刷新绑定
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleCalibrate}
                disabled={!backendReady || running || starting}
                title="真实跑 8 轮小游戏，从时间线日志算出单轮平均耗时并缓存"
              >
                <TimerReset className="size-4" />
                重新校准
              </Button>
              <Button
                className="bg-pink-400 text-white hover:bg-pink-500"
                onClick={running ? handleStop : handleStart}
                disabled={!backendReady || starting || stopping}
              >
                {running ? (
                  <Square className="size-4" />
                ) : (
                  <Play className="size-4" />
                )}
                {running
                  ? stopping
                    ? '正在停止…'
                    : '停止挂机'
                  : starting
                    ? '正在启动…'
                    : '开始挂机'}
              </Button>
            </div>
          </div>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-pink-400 transition-all"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            当前阶段：{PHASE_LABELS[status?.phase ?? 'IDLE'] ?? status?.phase ?? '空闲'}
            {status?.dry_run ? ' · 空跑模式（不发按键）' : ''}
            {!!status?.failed_rounds ? ` · 失败并退出 ${status.failed_rounds} 轮` : ''}
          </p>
          {status?.calibrating ? (
            <p className="mt-1 text-xs text-amber-500">
              耗时校准中 {status.round}/{status.calibration_target} 轮：跑完从时间线日志算平均，之后 ETA 按实测值计算
            </p>
          ) : status?.calibration_at ? (
            <p className="mt-1 text-xs text-slate-400">
              耗时校准：{status.avg_sec_per_round} 秒/轮（{status.sample_rounds} 段样本，{status.calibration_at}）
            </p>
          ) : (
            <p className="mt-1 text-xs text-slate-400">
              尚未校准：首次挂机将自动跑 8 轮校准，或点「重新校准」单独执行
            </p>
          )}
        </section>

        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-100 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
            <p className="text-xs text-slate-400">循环进度</p>
            <p className="mt-1 text-2xl font-semibold text-slate-800 dark:text-slate-100">
              {formatNumber(status?.round ?? 0)}
              <span className="text-base text-slate-400"> / {formatNumber(!status?.running ? plannedRounds : status?.max_rounds ?? plannedRounds)}</span>
            </p>
          </div>
          <div className="rounded-2xl border border-slate-100 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
            <p className="flex items-center gap-1 text-xs text-slate-400">
              <Clock className="size-3.5" /> 已耗时 / 预计剩余
            </p>
            <p className="mt-1 text-lg font-semibold text-slate-800 dark:text-slate-100">
              {formatDuration(status?.elapsed_sec ?? 0)}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{etaLabel}</p>
          </div>
          <div className="rounded-2xl border border-slate-100 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
            <p className="flex items-center gap-1 text-xs text-slate-400">
              <Coins className="size-3.5" /> 净赚噗灵（当前 / 总计）
            </p>
            <p className="mt-1 text-xl font-semibold text-pink-500">
              {formatNumber(status?.pplug_net ?? 0)}
              <span className="text-base text-slate-400"> / {formatNumber((!status?.running ? plannedRounds : status?.max_rounds ?? plannedRounds) * 500)}</span>
            </p>
            <p className="mt-0.5 text-xs text-slate-400">每轮净 500（收入 600 − 门票 100）</p>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-100 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/60">
          <h2 className="mb-4 text-sm font-semibold text-slate-800 dark:text-slate-100">运行设置</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              循环次数（1-267）
              <Input
                type="number"
                min={1}
                max={267}
                value={maxRounds}
                onChange={event => setMaxRounds(event.target.value)}
                disabled={running}
              />
            </label>
            <div className="flex flex-col gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              全部完成后在游戏内
              <Select value={inGameAction} onValueChange={setInGameAction} disabled={running}>
                <SelectTrigger className="w-full rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {IN_GAME_OPTIONS.map(option => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5 text-xs text-slate-500 dark:text-slate-400 sm:col-span-2">
              全部完成后的操作
              <Select value={endingAction} onValueChange={setEndingAction} disabled={running}>
                <SelectTrigger className="w-full rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ENDING_OPTIONS.map(option => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {endingAction === 'shutdown' && (
              <label className="flex items-center gap-2 text-xs text-red-500 sm:col-span-2">
                <Checkbox
                  checked={allowShutdown}
                  onCheckedChange={checked => setAllowShutdown(checked === true)}
                  disabled={running}
                />
                我确认允许在完成后关机（未勾选则只提示、不执行）
              </label>
            )}
            <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 sm:col-span-2">
              <Checkbox
                checked={dryRun}
                onCheckedChange={checked => setDryRun(checked === true)}
                disabled={running}
              />
              空跑模式：只记录转场时间线，不发送任何按键（首次调试建议开启）
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 sm:col-span-2">
              <Checkbox
                checked={cursorGuard}
                onCheckedChange={checked => setCursorGuard(checked === true)}
                disabled={running}
              />
              转场时回正鼠标位置：小游戏每轮结束会把光标拽到窗口中心，开启后几毫秒内拉回原位
            </label>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-100 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/60">
          <h2 className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-100">运行日志</h2>
          <div className="max-h-48 overflow-y-auto rounded-xl bg-slate-50 p-3 font-mono text-xs leading-6 text-slate-600 dark:bg-slate-950/60 dark:text-slate-300">
            {logs.length === 0 ? (
              <p className="text-slate-400">启动后这里会显示每轮完成情况。</p>
            ) : (
              logs.map((line, index) => <p key={`${index}-${line}`}>{line}</p>)
            )}
          </div>
          <p className="mt-2 text-xs text-slate-400">
            完整时间线保存在后端 logs/shuttle_adventure_timeline.json
          </p>
        </section>
      </SettingsPageLayout>
    </ScrollCenterLayout>
  )
}
