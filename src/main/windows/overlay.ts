import { join } from 'node:path'
import { BrowserWindow, ipcMain, screen } from 'electron'
import { createWindow } from 'lib/electron-app/factories/windows/create'
import { gameWindowTracker, type GameWindowBounds } from '../services/game-window-tracker'

const TOOLBAR_WIDTH = 500
let win: BrowserWindow | null = null
let timer: ReturnType<typeof setInterval> | undefined
const runs = new Set<string>()
let hasSeenGame = false
let lastLine = '正在准备任务…'
function publish(line: string) {
  lastLine = line
  if (win && !win.isDestroyed()) win.webContents.send('toolbar:line', line)
}
export function toolbarLog(id: string, message: string) {
  if (!runs.has(id) && !(id.startsWith('background:') && [...runs].some(r=>r.startsWith(id + ':')))) return
  const line = message.trim().split(/\r?\n/).filter(Boolean).pop()
  if (line) publish(line)
}
function placeToolbar(bounds: GameWindowBounds, fresh = true) {
  if (!win || win.isDestroyed() || !runs.size) return
  if (fresh && bounds.isGameWindowFound) hasSeenGame = true
  if (bounds.isGameWindowFound ? !bounds.isForeground || bounds.isMinimized : hasSeenGame) {
    if (win.isVisible()) win.hide()
    return
  }
  const anchor = bounds.isGameWindowFound ? bounds : screen.getPrimaryDisplay().bounds
  const width = Math.min(TOOLBAR_WIDTH, anchor.width)
  const x = anchor.x + Math.round((anchor.width - width) / 2)
  const y = anchor.y
  const old = win.getBounds()
  if (Math.abs(old.x-x)>1 || Math.abs(old.y-y)>1 || Math.abs(old.width-width)>1)
    win.setBounds({x, y, width, height: 38})
  if (!win.isVisible()) win.showInactive()
}
async function align() {
  placeToolbar(await gameWindowTracker.refresh())
}
export function startToolbar(id: string) {
  runs.add(id)
  publish("正在准备任务…")
  if (!timer) {
    placeToolbar(gameWindowTracker.getBounds(), false)
    timer = setInterval(() => void align(), 350)
  }
  void align()
}
export function stopToolbar(id?: string) {
  if (id) runs.delete(id); else runs.clear()
  if (runs.size) return
  hasSeenGame = false
  clearInterval(timer); timer = undefined
  if (win && !win.isDestroyed()) win.hide()
}
export async function OverlayWindow() {
  ipcMain.handle("toolbar:get", () => lastLine)
  win = createWindow({ id: 'overlay', title: '奇想盒 · 任务状态', width: TOOLBAR_WIDTH, height: 38,
    show: false, frame: false, transparent: true, resizable: false, focusable: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false, backgroundColor: '#00000000',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), backgroundThrottling: false } })
  win.setIgnoreMouseEvents(true)
  win.once('closed', () => { win = null; ipcMain.removeHandler("toolbar:get"); stopToolbar() })
  return win
}
