import { join } from 'node:path'
import { BrowserWindow, ipcMain } from 'electron'
import { createWindow } from 'lib/electron-app/factories/windows/create'
import { gameWindowTracker } from '../services/game-window-tracker'

let win: BrowserWindow | null = null
let timer: ReturnType<typeof setInterval> | undefined
const runs = new Set<string>()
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
async function align() {
  const bounds = await gameWindowTracker.refresh()
  if (!win || win.isDestroyed() || !runs.size) return
  if (!bounds.isGameWindowFound || !bounds.isForeground || bounds.isMinimized) {
    if (win.isVisible()) win.hide()
    return
  }
  const width = Math.min(660, bounds.width)
  const x = Math.round(bounds.x + (bounds.width - width) / 2), y = bounds.y + 6
  const old = win.getBounds()
  if (Math.abs(old.x-x)>1 || Math.abs(old.y-y)>1 || Math.abs(old.width-width)>1)
    win.setBounds({x, y, width, height: 38})
  if (!win.isVisible()) win.showInactive()
}
export function startToolbar(id: string) {
  runs.add(id)
  publish("正在准备任务…")
  if (!timer) timer = setInterval(() => void align(), 350)
  void align()
}
export function stopToolbar(id?: string) {
  if (id) runs.delete(id); else runs.clear()
  if (runs.size) return
  clearInterval(timer); timer = undefined
  if (win && !win.isDestroyed()) win.hide()
}
export async function OverlayWindow() {
  ipcMain.handle("toolbar:get", () => lastLine)
  win = createWindow({ id: 'overlay', title: '奇想盒 · 任务状态', width: 660, height: 38,
    show: false, frame: false, transparent: true, resizable: false, focusable: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false, backgroundColor: '#00000000',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), backgroundThrottling: false } })
  win.setIgnoreMouseEvents(true)
  win.once('closed', () => { win = null; ipcMain.removeHandler("toolbar:get"); stopToolbar() })
  return win
}
