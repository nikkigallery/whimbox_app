import { useCallback, useEffect, useState } from 'react'
import { Gamepad2, RefreshCw } from 'lucide-react'
import { IpcRpcClient } from 'renderer/lib/ipc-rpc'
import type { RpcState } from 'shared/rpc-types'
import { Button } from 'renderer/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from 'renderer/components/ui/select'
import { Badge } from 'renderer/components/ui/badge'
import { cn } from 'renderer/lib/utils'
import { toast } from 'sonner'

type BindMode = 'no_instance' | 'single' | 'multi'

type GameInstance = {
  pid: number
  exe?: string
  server: string
  server_label: string
  title?: string
  handle?: number
  alive?: boolean
}

type BindingInfo = {
  pid: number | null
  handle?: number | null
  server: string | null
  server_label: string
  title?: string
  alive?: boolean
}

type InstancesState = {
  instances?: GameInstance[]
  binding?: BindingInfo | null
  mode?: BindMode
  ok?: boolean
}

/**
 * 顶栏全局区服/实例绑定控件（奇想盒后端 Whimbox 多客户端绑定方案）。
 *
 * 这是「唯一一处」选择入口：所有功能页共享同一个后端 HANDLE_OBJ 单例，
 * 无需在各分界面各自放置。自动触发的活动前台窗口不读 HANDLE_OBJ，故无需此控件。
 *
 * 消费后端 RPC：
 *   handle.list_instances / handle.get_binding / handle.bind_instance
 *   handle.bind_server / handle.auto_bind / handle.unbind
 * 并监听推送 event.game_instances_changed（后端每 ~3s 检测、变化时广播），无需前端轮询。
 */
export function GameInstanceBinder({
  rpcClient,
  rpcState,
}: {
  rpcClient: IpcRpcClient
  rpcState: RpcState
}) {
  const [instances, setInstances] = useState<GameInstance[]>([])
  const [binding, setBinding] = useState<BindingInfo | null>(null)
  const [mode, setMode] = useState<BindMode>('no_instance')
  const [busy, setBusy] = useState(false)

  const connected = rpcState === 'open'

  const applyState = useCallback((data: InstancesState) => {
    if (data.instances) setInstances(data.instances)
    if (data.binding !== undefined) setBinding(data.binding)
    if (data.mode) setMode(data.mode)
  }, [])

  const pullState = useCallback(() => {
    if (!connected) return
    Promise.all([
      rpcClient.sendRequest<GameInstance[]>('handle.list_instances', {}),
      rpcClient.sendRequest<BindingInfo | null>('handle.get_binding', {}),
    ])
      .then(([inst, bind]) => {
        const list = inst ?? []
        applyState({
          instances: list,
          binding: bind ?? null,
          mode: list.length === 0 ? 'no_instance' : list.length === 1 ? 'single' : 'multi',
        })
      })
      .catch((err: unknown) => {
        toast.error('获取游戏实例失败：' + errMsg(err))
      })
  }, [connected, rpcClient, applyState])

  // 后端连接打开后拉取一次；并订阅实例变化推送
  useEffect(() => {
    if (!connected) {
      setInstances([])
      setBinding(null)
      setMode('no_instance')
      return
    }
    pullState()
    const off = rpcClient.on('notification', (n) => {
      if (n.method === 'event.game_instances_changed') {
        const p = n.params as InstancesState
        applyState({ instances: p?.instances, binding: p?.binding ?? null, mode: p?.mode })
      }
    })
    return () => off()
  }, [connected, pullState, rpcClient, applyState])

  const handleAutoBind = useCallback(() => {
    setBusy(true)
    rpcClient
      .sendRequest<InstancesState>('handle.auto_bind', {})
      .then((r) => {
        applyState({ binding: r?.binding ?? null, mode: r?.mode })
        toast.success('已自动绑定')
      })
      .catch((err: unknown) => toast.error('自动绑定失败：' + errMsg(err)))
      .finally(() => setBusy(false))
  }, [rpcClient, applyState])

  const handleUnbind = useCallback(() => {
    setBusy(true)
    rpcClient
      .sendRequest<InstancesState>('handle.unbind', {})
      .then((r) => {
        applyState({ binding: r?.binding ?? null })
        toast.success('已解绑')
      })
      .catch((err: unknown) => toast.error('解绑失败：' + errMsg(err)))
      .finally(() => setBusy(false))
  }, [rpcClient, applyState])

  const handleSelect = useCallback(
    (value: string) => {
      const pid = Number(value)
      if (!pid) return
      setBusy(true)
      rpcClient
        .sendRequest<InstancesState>('handle.bind_instance', { pid })
        .then((r) => {
          if (!r?.ok) {
            toast.error('绑定失败（实例可能已退出）')
            pullState()
            return
          }
          applyState({ binding: r?.binding ?? null })
          toast.success('已绑定到 pid ' + pid)
        })
        .catch((err: unknown) => {
          toast.error('切换绑定失败：' + errMsg(err))
          pullState()
        })
        .finally(() => setBusy(false))
    },
    [rpcClient, applyState, pullState],
  )

  const selectedValue = binding?.pid ? String(binding.pid) : undefined
  const selectDisabled = !connected || busy || mode === 'single' || mode === 'no_instance'

  return (
    <div className="app-no-drag flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/80 px-2 py-1 text-xs shadow-sm dark:border-slate-700 dark:bg-slate-800">
      <Gamepad2 className="size-3.5 text-pink-400" />
      <Select value={selectedValue} onValueChange={handleSelect} disabled={selectDisabled}>
        <SelectTrigger className="h-6 w-[132px] border-0 bg-transparent px-1 text-xs shadow-none focus:ring-0">
          <SelectValue
            placeholder={connected ? (mode === 'no_instance' ? '未检测到游戏' : '请选择区服') : '后端未连接'}
          />
        </SelectTrigger>
        <SelectContent>
          {instances.map((it) => (
            <SelectItem key={it.pid} value={String(it.pid)}>
              {it.server_label} · pid {it.pid}
              {it.alive ? '' : ' (已退出)'}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {binding?.pid ? (
        <Badge
          variant={binding.alive ? 'default' : 'outline'}
          className={cn(binding.alive ? 'bg-pink-500/15 text-pink-300' : '')}
        >
          {binding.server_label}
          {binding.alive ? ' · 运行中' : ' · 已退出'}
        </Badge>
      ) : (
        <Badge variant="outline">未绑定</Badge>
      )}

      <Button variant="ghost" size="xs" onClick={pullState} disabled={!connected || busy} title="刷新">
        <RefreshCw className="size-3" />
      </Button>
      <Button variant="ghost" size="xs" onClick={handleAutoBind} disabled={!connected || busy}>
        自动绑定
      </Button>
      <Button
        variant="outline"
        size="xs"
        onClick={handleUnbind}
        disabled={!binding?.pid || busy}
      >
        解绑
      </Button>
    </div>
  )
}

function errMsg(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) return String((err as { message: unknown }).message)
  return String(err)
}
