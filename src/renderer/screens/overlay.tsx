import { useEffect, useState } from 'react'

export function OverlayScreen() {
  const [line, setLine] = useState('正在准备任务…')
  const [keys, setKeys] = useState({pause: ']', stop: '/'})
  useEffect(() => {
    document.documentElement.classList.add('overlay-window')
    document.body.classList.add('overlay-window')
    const readKeys = async () => {
      const r = await window.App.rpc.request('config.get', {path: 'Whimbox'}) as {
        value?: Record<string, {value?: string}> }
      setKeys({pause: r.value?.pause_key?.value || ']', stop: r.value?.stop_key?.value || '/'})
    }
    let alive = true
    let notified = false
    const off = window.App.toolbar.onLine(value => { notified = true; setLine(value) })
    void window.App.toolbar.get().then(value => { if (alive && !notified) setLine(value) }).catch(() => {})
    const offStatus = window.App.rpc.onNotification(n => {
      if (n.method === 'event.run.status' && (n.params as {phase?: string})?.phase === 'started')
        void readKeys().catch(() => {})
    })
    void readKeys().catch(() => {})
    return () => { alive = false; offStatus(); off(); document.documentElement.classList.remove('overlay-window'); document.body.classList.remove('overlay-window') }
  }, [])
  return <div className="flex h-[36px] items-center gap-3 rounded-full bg-slate-950/85 px-4 text-xs text-white">
    <strong className="shrink-0 text-pink-200">奇想盒</strong>
    <span className="min-w-0 flex-1 truncate" aria-live="polite" key={line} style={{animation:'hud-in .18s ease-out'}}>{line}</span>
    <span className="shrink-0 text-slate-200">暂停/继续：{keys.pause}　停止：{keys.stop}</span>
    <style>{'@keyframes hud-in { from { transform: translateY(6px); opacity: .3 } to { transform: none; opacity: 1 } }'}</style>
  </div>
}
