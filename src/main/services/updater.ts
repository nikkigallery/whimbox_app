import { app, ipcMain, type BrowserWindow } from 'electron'
import pkg from 'electron-updater'
import { basename } from 'node:path'
import { ENVIRONMENT } from 'shared/constants'
import type { AppUpdateState } from 'shared/update'
import { compareVersion } from 'shared/version'
import { getAccessToken, getAuthState } from './auth-store'
import { backendManager } from './backend-manager'
import { downloader, type DownloadProgress } from './downloader'
import { apiRequest } from './launcher-api'
import { pythonManager } from './python-manager'
import { reconnectRpcNow } from './rpc-bridge'

const { autoUpdater } = pkg
const FEED = 'https://www.nikkigallery.vip/api/v1/whimbox/latest/electron/'
let mainWindow: BrowserWindow | null = null
let state: AppUpdateState = { status: 'idle', message: '' }
let staged: { wheel: string | null; electron: boolean } | null = null
let preparing: Promise<AppUpdateState> | null = null

type TaskProgressPayload = {
  status: 'running' | 'success' | 'error'
  title?: string
  message?: string
  progress?: number
  error?: string
}

function sendTaskProgress(payload: TaskProgressPayload) {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send('launcher:task-progress', payload)
  }
}

function lastLine(output: string | undefined, fallback: string): string {
  if (!output || !output.trim()) return fallback
  const line = output.trim().split(/\r?\n/).pop()?.trim()
  return line || fallback
}

function publish(status: AppUpdateState['status'], message: string) {
  if (state.status !== status || state.message !== message) {
    state = { status, message }
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.send('app:update-state', state)
    }
  }
  return state
}

function fail(err: unknown) {
  const wasInstalling = state.status === 'installing'
  const message = err instanceof Error ? err.message : String(err)
  staged = null
  if (wasInstalling) {
    sendTaskProgress({ status: 'error', title: '更新中', error: message })
  }
  return publish('error', message)
}

async function prepare() {
  publish('checking', '正在检查更新…')
  try {
    if (!getAuthState()?.user.is_vip) throw new Error('请先登录并开通自动更新')
    const local = await backendManager.refreshBackendStatus()
    const info = await apiRequest<{ version: string; url: string; md5: string }>(
      '/whimbox/latest/backend', { requireAuth: true },
    )
    if (!info?.version) throw new Error('未获取到后端版本信息')
    let wheel: string | null = null
    if (!local.installed || compareVersion(info.version, local.version ?? '0') > 0) {
      if (!info.url || !/^[a-f0-9]{32}$/i.test(info.md5)) throw new Error('后端更新包信息不完整')
      const fileName = basename(new URL(info.url).pathname)
      const progress = (p: DownloadProgress) => {
        if (p.fileName === fileName && p.total) publish('downloading', '下载后端更新 ' + p.progress + '%')
      }
      publish('downloading', '正在下载后端更新…')
      downloader.on('progress', progress)
      try {
        wheel = await downloader.downloadWheelPackage({ ...info, fileName, md5: info.md5.toLowerCase() })
      } finally {
        downloader.off('progress', progress)
      }
    }

    let electron = false
    if (!ENVIRONMENT.IS_DEV) {
      autoUpdater.requestHeaders = { Authorization: 'Bearer ' + getAccessToken() }
      publish('checking', '正在检查客户端更新…')
      const result = await autoUpdater.checkForUpdates()
      if (!result) throw new Error('无法检查客户端版本')
      electron = result.isUpdateAvailable
      if (electron) {
        publish('downloading', '正在下载客户端更新…')
        await autoUpdater.downloadUpdate()
      }
    }
    if (!wheel && !electron) return publish('up-to-date', '当前已是最新版本')
    staged = { wheel, electron }
    return publish('ready', '更新已就绪')
  } catch (err) {
    return fail(err)
  }
}

async function install(onExit: boolean) {
  if (state.status !== 'ready' || !staged) return
  const { wheel, electron } = staged
  const title = '更新中'
  let installProgress = 0
  publish('installing', wheel ? '正在安装后端更新…' : '正在安装客户端更新…')
  sendTaskProgress({
    status: 'running',
    title,
    message: wheel ? '正在停止后台服务…' : '正在准备安装客户端更新…',
    progress: 0,
  })

  const onSpeedTestStart = (data: { message?: string }) => {
    sendTaskProgress({
      status: 'running',
      title,
      message: data.message || '正在测试 pip 源速度…',
      progress: installProgress,
    })
  }
  const onInstallStart = () => {
    installProgress = 0
    sendTaskProgress({ status: 'running', title, message: '正在安装后端更新…', progress: 0 })
  }
  const onInstallProgress = (data: { output?: string }) => {
    installProgress += 0.25
    if (installProgress > 100) installProgress = 0
    sendTaskProgress({
      status: 'running',
      title,
      message: lastLine(data.output, '正在安装后端更新…'),
      progress: installProgress,
    })
  }

  const wasRunning = backendManager.isRunning()
  try {
    await backendManager.stopBackend()
    if (wheel) {
      pythonManager.on('speed-test-start', onSpeedTestStart)
      pythonManager.once('install-start', onInstallStart)
      pythonManager.on('install-progress', onInstallProgress)
      try {
        await backendManager.installWhl(wheel)
      } finally {
        pythonManager.off('speed-test-start', onSpeedTestStart)
        pythonManager.off('install-start', onInstallStart)
        pythonManager.off('install-progress', onInstallProgress)
      }
    }
    if (electron) {
      publish('installing', '正在安装客户端更新…')
      sendTaskProgress({
        status: 'running',
        title,
        message: onExit ? '正在安装客户端更新，即将退出…' : '正在安装客户端更新，即将重启…',
        progress: 100,
      })
      // electron-updater can emit an install error synchronously instead of throwing.
      let installerError: Error | undefined
      const onError = (error: Error) => { installerError = error }
      autoUpdater.once('error', onError)
      try {
        autoUpdater.quitAndInstall(true, !onExit)
        if (installerError) throw installerError
      } finally {
        autoUpdater.off('error', onError)
      }
    } else {
      sendTaskProgress({
        status: 'running',
        title,
        message: onExit ? '后端更新完成，正在退出奇想盒…' : '后端更新完成，正在重启奇想盒…',
        progress: 100,
      })
      if (!onExit) app.relaunch()
      app.quit()
    }
  } catch (err) {
    fail(err)
    if (wasRunning && !backendManager.isRunning()) {
      await backendManager.launchBackend()
      reconnectRpcNow()
    }
  }
}

// Only intercept a user closing the main window. before-quit detaches it for
// explicit application quits (including unattended tasks and the installer).
export function holdUpdateClose(window: BrowserWindow) {
  if (window !== mainWindow) return false
  if (state.status === 'installing') return true
  if (state.status !== 'ready') return false
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
  window.webContents.send('app:update-exit-prompt')
  return true
}

export function registerAppUpdater(window: BrowserWindow) {
  mainWindow = window
  autoUpdater.setFeedURL(FEED)
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.on('download-progress', p => {
    publish('downloading', '下载客户端更新 ' + Math.round(p.percent) + '%')
  })
  autoUpdater.on('error', err => {
    // Check/download reject their promises; quitAndInstall reports errors via this event.
    if (state.status === 'installing') fail(err)
  })
  ipcMain.handle('app:update-snapshot', () => state)
  ipcMain.handle('app:check-for-updates', () => {
    if (staged || state.status === 'installing') return state
    preparing ??= prepare().finally(() => { preparing = null })
    return preparing
  })
  ipcMain.handle('app:install-ready', (_, onExit: boolean) => install(onExit === true))
  ipcMain.handle('app:exit-without-update', () => {
    if (state.status !== 'installing') app.quit()
  })
}

export function unregisterAppUpdater() {
  mainWindow = null
}
