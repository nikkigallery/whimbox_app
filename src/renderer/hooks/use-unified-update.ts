import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { TaskProgressState } from 'renderer/components/global-progress-modal'
import type { AppUpdateState } from 'shared/update'
import { compareVersion } from 'shared/version'

export function useUnifiedUpdate({ launcherApi, appUpdater, setTaskProgressState }: {
  launcherApi: typeof window.App.launcher
  appUpdater: typeof window.App.appUpdater
  setTaskProgressState: (state: TaskProgressState) => void
}) {
  const [backendStatus, setBackendStatus] = useState<{ version: string | null } | null>(null)
  const [electronVersion, setElectronVersion] = useState('')
  const [updateState, setUpdateState] = useState<AppUpdateState>({ status: 'idle', message: '' })
  const [updatePromptOpen, setUpdatePromptOpen] = useState(false)
  const bv = backendStatus?.version ?? '0.0.0'
  const displayVersion = compareVersion(electronVersion || '0', bv) >= 0 ? electronVersion : bv

  useEffect(() => {
    void launcherApi.getAppVersion().then(setElectronVersion)
    void launcherApi.getBackendStatus().then(setBackendStatus)
  }, [launcherApi])

  useEffect(() => {
    let received = false
    const off = appUpdater.onUpdateState(state => {
      received = true
      setUpdateState(state)
    })
    void appUpdater.getState().then(state => { if (!received) setUpdateState(state) })
    const offExit = appUpdater.onExitPrompt(() => setUpdatePromptOpen(true))
    return () => { received = true; off(); offExit() }
  }, [appUpdater])

  const runUnifiedUpdateCheck = useCallback(async (fromSettings: boolean) => {
    try {
      const state = await appUpdater.checkForUpdates()
      if (fromSettings) {
        if (state.status === 'error') toast.error(state.message)
        else toast.info(state.status === 'ready' ? '更新已就绪，点击标题栏即可安装' : state.message)
      }
    } catch (err) {
      if (fromSettings) toast.error(String(err))
    }
  }, [appUpdater])

  const installReady = (onExit: boolean) => {
    setUpdatePromptOpen(false)
    void appUpdater.installReady(onExit).catch(err => toast.error(String(err)))
  }

  const handleManualAppUpdate = useCallback(async () => {
    const path = await launcherApi.selectWhlFile()
    if (!path) return
    setTaskProgressState({ status: 'running', title: '更新中', message: '正在安装…' })
    try {
      await launcherApi.installWhl(path)
      const status = await launcherApi.getBackendStatus()
      setBackendStatus(status)
    } catch (err) {
      setTaskProgressState({
        status: 'error',
        title: '更新中',
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }, [launcherApi, setTaskProgressState])

  return {
    displayVersion, updateState, updatePromptOpen, installReady, runUnifiedUpdateCheck,
    closeUpdatePrompt: () => setUpdatePromptOpen(false),
    handleCheckAppUpdate: () => runUnifiedUpdateCheck(true),
    handleManualAppUpdate,
  }
}
