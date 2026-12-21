import {
  app,
  BrowserWindow,
  ipcMain,
  safeStorage,
  session,
  type WebContents,
} from 'electron'
import log from 'electron-log/main.js'
import Store from 'electron-store'
import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'

import { registerExternallyManagedNavigationSession } from 'lib/electron-app/security/navigation-policy'

import { waitForRpcConnected, sendRpcRequest } from './rpc-bridge'

import { syncJournalAccount, isJournalAuthFailure, isJournalUnavailable, SYNC_INTERVAL_MS, KEEPALIVE_RETRY_MS } from './journal-sync-policy'

const STORAGE_POLL_INTERVAL_MS = 400
const MAP_MASK_KEEPALIVE_POLL_MS = 5000
const MAP_MASK_KEEPALIVE_COOLDOWN_MS = 45_000

type PearPalRegion = 'cn' | 'oversea'

type PearPalLoginConfig = {
  label: string
  url: string
  host: string
  partition: string
}

const LOGIN_CONFIGS: Record<PearPalRegion, PearPalLoginConfig> = {
  cn: {
    label: '国服/B服',
    url: 'https://myl.nuanpaper.com/tools/map',
    host: 'myl.nuanpaper.com',
    // Keep the existing partition so current users stay signed in.
    partition: 'persist:whimbox-pearpal-login',
  },
  oversea: {
    label: '国际服',
    url: 'https://pearpal.infoldgames.com/tools/map',
    host: 'pearpal.infoldgames.com',
    partition: 'persist:whimbox-pearpal-login-oversea',
  },
}

type PearPalLoginStorage = {
  momoToken: string
  momoNid: string
}

let journalWindow: BrowserWindow | null = null
let loginWindowRef: BrowserWindow | null = null
let loginPromise: Promise<unknown> | null = null
let loginRegion: PearPalRegion | null = null

function parseRegion(value: unknown): PearPalRegion {
  if (value === 'cn' || value === 'oversea') return value
  throw new Error('不支持的美鸭梨区服')
}

function readLoginStorageScript(host: string) {
  return `
(() => {
  if (location.hostname !== ${JSON.stringify(host)}) return null
  return {
    momoToken: localStorage.getItem('momoToken') || '',
    momoNid: localStorage.getItem('momoNid') || ''
  }
})()
`
}

function isAllowedNavigation(url: string) {
  try {
    return new URL(url).protocol === 'https:'
  } catch {
    return false
  }
}

function isLoginPage(contents: WebContents, host: string) {
  try {
    return new URL(contents.getURL()).hostname === host
  } catch {
    return false
  }
}

function loginWebPreferences(partition: string) {
  const loginSession = session.fromPartition(partition)
  registerExternallyManagedNavigationSession(loginSession)
  return {
    session: loginSession,
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    webSecurity: true,
  }
}

function configureNavigation(
  contents: WebContents,
  owner: BrowserWindow,
  partition: string
) {
  contents.setWindowOpenHandler(({ url }) => {
    if (!isAllowedNavigation(url)) return { action: 'deny' }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        parent: owner,
        autoHideMenuBar: true,
        webPreferences: loginWebPreferences(partition),
      },
    }
  })
  contents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url)) event.preventDefault()
  })
  contents.on('did-create-window', childWindow => {
    configureNavigation(childWindow.webContents, childWindow, partition)
  })
}

function createLoginWindow(
  parent: BrowserWindow,
  config: PearPalLoginConfig
): Promise<PearPalLoginStorage> {
  return new Promise((resolve, reject) => {
    const window = new BrowserWindow({
      title: `奇想盒 - 美鸭梨${config.label}登录`,
      width: 1100,
      height: 760,
      minWidth: 800,
      minHeight: 600,
      show: false,
      autoHideMenuBar: true,
      parent: parent.isDestroyed() ? undefined : parent,
      webPreferences: loginWebPreferences(config.partition),
    })
    loginWindowRef = window

    let settled = false
    let pollTimer: ReturnType<typeof setInterval> | null = null

    const cleanup = () => {
      if (pollTimer) {
        clearInterval(pollTimer)
        pollTimer = null
      }
    }

    const finish = (credentials: PearPalLoginStorage) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(credentials)
      if (!window.isDestroyed()) window.destroy()
    }

    const fail = (error: Error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
      if (!window.isDestroyed()) window.destroy()
    }

    const readLoginStorage = async () => {
      if (
        settled ||
        window.isDestroyed() ||
        !isLoginPage(window.webContents, config.host)
      )
        return
      try {
        const value = (await window.webContents.executeJavaScript(
          readLoginStorageScript(config.host),
          true
        )) as Partial<PearPalLoginStorage> | null
        if (
          typeof value?.momoToken === 'string' &&
          value.momoToken.length > 0 &&
          typeof value.momoNid === 'string' &&
          value.momoNid.length > 0
        ) {
          finish({ momoToken: value.momoToken, momoNid: value.momoNid })
        }
      } catch (error) {
        log.debug(
          `[pearpal-login] local storage is not ready: ${error instanceof Error ? error.message : String(error)}`
        )
      }
    }

    configureNavigation(window.webContents, window, config.partition)
    window.webContents.on(
      'did-fail-load',
      (_event, errorCode, errorDescription, _validatedUrl, isMainFrame) => {
        if (!isMainFrame || errorCode === -3) return
        fail(
          new Error(
            `美鸭梨登录页面加载失败：${errorDescription} (${errorCode})`
          )
        )
      }
    )
    window.webContents.on('did-finish-load', () => {
      void readLoginStorage()
    })
    window.once('ready-to-show', () => {
      if (!window.isDestroyed()) window.show()
    })
    window.once('closed', () => {
      cleanup()
      if (loginWindowRef === window) loginWindowRef = null
      if (!settled) {
        settled = true
        reject(new Error('用户关闭了美鸭梨登录窗口'))
      }
    })

    pollTimer = setInterval(
      () => void readLoginStorage(),
      STORAGE_POLL_INTERVAL_MS
    )
    void window.loadURL(config.url).catch(error => {
      fail(
        new Error(
          `无法打开美鸭梨登录页面：${error instanceof Error ? error.message : String(error)}`
        )
      )
    })
  })
}

async function openAndAuthenticate(
  parent: BrowserWindow,
  regionValue: unknown
) {
  const region = parseRegion(regionValue)
  if (loginPromise) {
    if (loginRegion !== region) {
      throw new Error('请先完成或关闭当前区服的美鸭梨登录窗口')
    }
    const window = loginWindowRef
    if (window && !window.isDestroyed()) {
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
    }
    return loginPromise
  }

  loginRegion = region
  loginPromise = (async () => {
    const credentials = await createLoginWindow(parent, LOGIN_CONFIGS[region])
    return sendRpcRequest('map_mask.submit_pearpal_login', {
      region,
      momo_token: credentials.momoToken,
      momo_nid: credentials.momoNid,
    })
  })().finally(() => {
    loginPromise = null
    loginRegion = null
  })
  return loginPromise
}

async function clearLoginInformation(regionValue: unknown) {
  const region = parseRegion(regionValue)
  const window = loginWindowRef
  if (loginRegion === region && window && !window.isDestroyed()) window.destroy()

  const loginSession = session.fromPartition(LOGIN_CONFIGS[region].partition)
  await loginSession.clearStorageData()
  await loginSession.clearCache()

  // Remove the profile used by the retired Python WebView implementation.
  if (region === 'cn') {
    const localAppData =
      process.env.LOCALAPPDATA || join(app.getPath('home'), 'AppData', 'Local')
    const legacyStoragePath = join(localAppData, 'Whimbox', 'pearpal-webview')
    await rm(legacyStoragePath, { recursive: true, force: true }).catch(error => {
      log.warn(
        `[pearpal-login] failed to remove legacy storage: ${error instanceof Error ? error.message : String(error)}`
      )
    })
  }

  return sendRpcRequest('map_mask.clear_pearpal_login', { region })
}

type VerifiedSession = {credentials: PearPalLoginStorage; lastVerified: number}
type StoredSession = {encrypted: string; lastVerified: number}
const profiles = new Store<{
  accounts: Record<string,string>; verified: Record<string,StoredSession>
}>({name:'journal-accounts', defaults:{accounts:{}, verified:{}}})
const memory = new Map<string, VerifiedSession>()
const retryAfter = new Map<string, number>()
const problems: Record<string,string> = {}
let interval: ReturnType<typeof setInterval> | undefined
let mapMaskKeepAliveInterval: ReturnType<typeof setInterval> | undefined
let mapMaskKeepAliveInFlight = false
let mapMaskKeepAliveCooldownUntil = 0
let active = false
let sweeping = false
const jobs = new Map<string,Promise<void>>()
const hidden = new Set<BrowserWindow>()
function detail(error: unknown) {
  return String((error as {data?:{detail?:string}})?.data?.detail || (error instanceof Error ? error.message : '手账同步暂时失败'))
}

// Partition IDs are unique to one login. Never store plaintext credentials
// in electron-store or send them to the dashboard renderer.
function remember(partition: string, credentials: PearPalLoginStorage) {
  const lastVerified = Date.now()
  memory.set(partition, {credentials, lastVerified})
  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(JSON.stringify(credentials)).toString('base64')
    profiles.set('verified',{...profiles.get('verified'), [partition]: {encrypted, lastVerified}})
  }
  retryAfter.delete(partition)
}
function recall(partition: string): VerifiedSession | undefined {
  const entry = memory.get(partition)
  if (entry) return entry
  const saved = profiles.get('verified')[partition]
  if (!saved || !safeStorage.isEncryptionAvailable()) return
  try {
    const credentials = JSON.parse(safeStorage.decryptString(Buffer.from(saved.encrypted, 'base64')))
    if (typeof credentials?.momoToken !== 'string' || typeof credentials?.momoNid !== 'string') return
    const decoded = {credentials, lastVerified: saved.lastVerified || 0}
    memory.set(partition, decoded)
    return decoded
  } catch { return undefined } // Migrate/recover using this partition's own browser session.
}
function forget(partition: string) {
  memory.delete(partition)
  retryAfter.delete(partition)
  const saved = {...profiles.get('verified')}
  delete saved[partition]
  profiles.set('verified',saved)
}

function journalRegion(id: string): PearPalRegion { return id.startsWith('oversea:') ? 'oversea' : 'cn' }
function journalMethod(region: PearPalRegion) { return region === 'cn' ? 'dashboard.sync' : 'dashboard.sync_oversea' }

function syncWith(uid: string, value: PearPalLoginStorage) {
  return sendRpcRequest(journalMethod(journalRegion(uid)),{momo_token:value.momoToken,momo_nid:value.momoNid,expected_uid:uid})
}
async function keepAlive(uid: string, partition: string) {
  const config = LOGIN_CONFIGS[journalRegion(uid)]
  const win = new BrowserWindow({show:false, skipTaskbar:true, webPreferences:{
    ...loginWebPreferences(partition), backgroundThrottling:false }})
  hidden.add(win)
  const deadline = setTimeout(()=>{ if (!win.isDestroyed()) win.destroy() }, 35_000)
  try {
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    await win.loadURL('https://' + config.host + '/home').catch(() => { throw new Error('暂时无法连接美鸭梨，下次将自动重试') })
    // Give the official home page time to refresh its own Local Storage after load.
    await new Promise(resolve=>setTimeout(resolve,6000))
    const until = Date.now() + 18_000
    let last: string | undefined
    do {
      if (!active || profiles.get('accounts')[uid] !== partition) return
      if (win.isDestroyed()) throw new Error('美鸭梨会话保活超时，下次将自动重试')
      if (isLoginPage(win.webContents, config.host)) {
        const v = await win.webContents.executeJavaScript(readLoginStorageScript(config.host)) as PearPalLoginStorage|null
        const pair = v && JSON.stringify([v.momoToken,v.momoNid])
        if (v?.momoToken && v.momoNid && pair && pair !== last) {
          last = pair
          try {
            await syncWith(uid,v)
            if (active && profiles.get('accounts')[uid] === partition) remember(partition,v)
            return
          } catch (error) {
            if (!isJournalAuthFailure(error)) throw error
          }
        }
      }
      await new Promise(resolve=>setTimeout(resolve,800))
    } while (Date.now()<until)
    throw new Error('美鸭梨会话未能自动续期，请重新登录')
  } finally {
    clearTimeout(deadline); hidden.delete(win); if (!win.isDestroyed()) win.destroy()
  }
}
async function backgroundSync(uid: string, partition: string, changed: () => void) {
  const cached = recall(partition)
  await syncJournalAccount(cached, retryAfter.get(partition) || 0, async () => {
    await syncWith(uid, cached!.credentials)
    if (problems[uid]) {
      delete problems[uid]
      changed() // Clear a stale warning without waiting for the optional browser check.
    }
  }, async () => {
    try { await keepAlive(uid, partition) }
    catch (error) { retryAfter.set(partition, Date.now() + KEEPALIVE_RETRY_MS); throw error }
  })
  delete problems[uid]
}
async function keepAliveMapMask(region: PearPalRegion) {
  const config = LOGIN_CONFIGS[region]
  const win = new BrowserWindow({
    show: false,
    skipTaskbar: true,
    webPreferences: {
      ...loginWebPreferences(config.partition),
      backgroundThrottling: false,
    },
  })
  hidden.add(win)
  const deadline = setTimeout(() => {
    if (!win.isDestroyed()) win.destroy()
  }, 30_000)
  log.info(`[pearpal-login] starting silent keep-alive for map-mask (${region})`)
  try {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    await win.loadURL(config.url)
    await new Promise(resolve => setTimeout(resolve, 5000))
    const until = Date.now() + 15_000
    let lastPair: string | undefined
    while (Date.now() < until) {
      if (!active || win.isDestroyed()) return
      if (isLoginPage(win.webContents, config.host)) {
        const value = (await win.webContents.executeJavaScript(
          readLoginStorageScript(config.host),
          true
        )) as Partial<PearPalLoginStorage> | null
        const pair =
          value?.momoToken && value?.momoNid
            ? JSON.stringify([value.momoToken, value.momoNid])
            : ''
        if (value?.momoToken && value?.momoNid && pair && pair !== lastPair) {
          lastPair = pair
          await sendRpcRequest('map_mask.submit_pearpal_login', {
            region,
            momo_token: value.momoToken,
            momo_nid: value.momoNid,
            silent: true,
          })
          await new Promise(resolve => setTimeout(resolve, 1500))
          const status = (await sendRpcRequest('map_mask.get_user_status')) as {
            needs_keepalive?: boolean
            auth_state?: string
          } | null
          if (!status?.needs_keepalive && status?.auth_state === 'authenticated') {
            log.info(`[pearpal-login] map-mask keep-alive succeeded (${region})`)
            return
          }
        }
      }
      await new Promise(resolve => setTimeout(resolve, 800))
    }
    log.warn(`[pearpal-login] map-mask keep-alive timed out (${region})`)
  } catch (error) {
    log.warn(
      `[pearpal-login] map-mask keep-alive failed (${region}): ${error instanceof Error ? error.message : String(error)}`
    )
  } finally {
    clearTimeout(deadline)
    hidden.delete(win)
    if (!win.isDestroyed()) win.destroy()
  }
}

export function registerPearPalLoginIpc(parent: BrowserWindow) {
  active = true
  const changed = () => { if (!parent.isDestroyed()) parent.webContents.send('journal:changed') }
  const sweep = async () => {
    if (sweeping || !active) return
    sweeping = true
    try {
      if (!await waitForRpcConnected(60000)) return
      for (const [uid, partition] of Object.entries(profiles.get('accounts'))) {
        if (!active || jobs.has(uid) || profiles.get('accounts')[uid] !== partition) continue
        const job = backgroundSync(uid,partition,changed).catch(e=>{problems[uid]=detail(e)}).finally(changed)
        jobs.set(uid,job); await job; jobs.delete(uid)
      }
    } finally { sweeping=false }
  }
  void sweep()
  interval=setInterval(()=>void sweep(),SYNC_INTERVAL_MS)
  const pollMapMaskKeepAlive = async () => {
    if (
      !active ||
      mapMaskKeepAliveInFlight ||
      loginPromise ||
      Date.now() < mapMaskKeepAliveCooldownUntil
    ) {
      return
    }
    try {
      const status = (await sendRpcRequest('map_mask.get_user_status')) as {
        needs_keepalive?: boolean
        region?: string
      } | null
      if (!status?.needs_keepalive) return
      mapMaskKeepAliveInFlight = true
      mapMaskKeepAliveCooldownUntil = Date.now() + MAP_MASK_KEEPALIVE_COOLDOWN_MS
      await keepAliveMapMask(parseRegion(status.region || 'cn'))
    } catch {
      // Ignore while RPC is not connected yet.
    } finally {
      mapMaskKeepAliveInFlight = false
    }
  }
  mapMaskKeepAliveInterval = setInterval(
    () => void pollMapMaskKeepAlive(),
    MAP_MASK_KEEPALIVE_POLL_MS
  )
  ipcMain.handle('journal:accounts',()=>({uids:Object.keys(profiles.get('accounts')),problems}))
  ipcMain.handle('journal:logout',async (_,uid:string)=>{
    if (!/^(?:oversea:)?\d{6,12}$/.test(uid)) throw new Error('无效的角色编号')
    const accounts={...profiles.get('accounts')}, partition=accounts[uid]
    delete accounts[uid]; profiles.set('accounts',accounts)
    await jobs.get(uid)
    if (partition) { forget(partition); await session.fromPartition(partition).clearStorageData() }
    delete problems[uid]
    await sendRpcRequest('dashboard.logout',{uid}); changed()
  })
  ipcMain.handle('journal:refresh', async (_, uid: string) => {
    if (typeof uid !== 'string' || !/^(?:oversea:)?\d{6,12}$/.test(uid)) throw new Error('无效的角色编号')
    const partition = profiles.get('accounts')[uid]
    if (!partition) throw new Error('该账号已退出，请重新选择')
    // Serialize with automatic sync and logout; this action itself never opens a window.
    while (jobs.has(uid)) await jobs.get(uid)
    if (profiles.get('accounts')[uid] !== partition) throw new Error('账号状态已改变')
    let ok = false
    let temporaryFailure: string | undefined
    const job = (async () => {
      const saved = recall(partition)
      if (saved) {
        await syncWith(uid, saved.credentials)
      } else {
        // Older profiles can still have valid credentials in their browser partition.
        await keepAlive(uid, partition)
      }
      delete problems[uid]
      ok = true
    })().catch(e => {
      problems[uid] = detail(e)
      if (isJournalUnavailable(e)) temporaryFailure = problems[uid]
    })
    jobs.set(uid, job)
    try { await job } finally { jobs.delete(uid); changed() }
    if (profiles.get('accounts')[uid] !== partition) throw new Error('账号状态已改变')
    if (temporaryFailure) throw new Error(temporaryFailure) // No interactive login for a service outage.
    return ok
  })
  ipcMain.handle('journal:login', async (_, expectedUid?:string, regionChoice?:unknown) => {
    if (expectedUid !== undefined && (typeof expectedUid !== 'string' || !/^(?:oversea:)?\d{6,12}$/.test(expectedUid))) throw new Error('无效的角色编号')
    if (journalWindow && !journalWindow.isDestroyed()) {
      journalWindow.focus()
      throw new Error('请先完成已打开的手账同步')
    }
    const partition = 'persist:whimbox-journal-' + randomUUID()
    let keep = false
    const region = expectedUid ? journalRegion(expectedUid) : parseRegion(regionChoice)
    const config = LOGIN_CONFIGS[region]
    const win = new BrowserWindow({ parent, width: 1040, height: 760, autoHideMenuBar: true,
      title: '美鸭梨手账 · 登录并同步游戏数据后将自动关闭', webPreferences: loginWebPreferences(partition) })
    journalWindow = win
    win.on('page-title-updated', event => event.preventDefault())
    configureNavigation(win.webContents, win, partition)
    try {
      const {credentials, result} = await new Promise<{
        credentials: PearPalLoginStorage; result: {uid:string}
      }>((resolve, reject) => {
        let pending = false
        let closing = false
        let nextAttempt = 0
        const check = async () => {
          if (pending || win.isDestroyed() || !isLoginPage(win.webContents, config.host) || Date.now() < nextAttempt) return
          pending = true
          try {
            const value = await win.webContents.executeJavaScript(readLoginStorageScript(config.host)) as PearPalLoginStorage | null
            if (!value?.momoToken || !value.momoNid || win.isDestroyed()) return
            nextAttempt = Date.now() + 10_000
            win.setTitle('美鸭梨手账 · 正在确认角色并同步看板…')
            const result = await sendRpcRequest<{uid:string}>(journalMethod(region), {momo_token:value.momoToken,momo_nid:value.momoNid,expected_uid:expectedUid})
            if (win.isDestroyed()) return
            resolve({credentials:value,result})
            win.destroy()
          } catch (error) {
            if (!win.isDestroyed()) win.setTitle('美鸭梨手账 · ' + detail(error))
          } finally {
            pending = false
            if (closing && !win.isDestroyed()) win.destroy()
          }
        }
        // Let an outstanding verification finish before accepting a manual close.
        win.on('close', event => { if (pending) { closing = true; event.preventDefault() } })
        const poll = setInterval(()=>void check(), 800)
        win.once('closed', () => {
          clearInterval(poll)
          journalWindow = null
          reject(new Error('已取消美鸭梨手账同步'))
        })
        void win.loadURL('https://' + config.host + '/tools/journal').catch(() => {
          reject(new Error('无法打开美鸭梨手账，请检查网络'))
          if (!win.isDestroyed()) win.destroy()
        })
      })
      const old = profiles.get('accounts')[result.uid]
      await jobs.get(result.uid)
      remember(partition,credentials)
      profiles.set('accounts',{...profiles.get('accounts'),[result.uid]:partition})
      keep = true
      if (old && old!==partition) { forget(old); await session.fromPartition(old).clearStorageData() }
      delete problems[result.uid]; changed(); return result
    } catch (error) {
      if (error instanceof Error) throw error
      const detail = (error as { data?: { detail?: unknown } })?.data?.detail
      throw new Error(typeof detail === 'string' ? detail : '手账同步失败，请重新登录并同步游戏数据')
    } finally {
      if (!keep) await session.fromPartition(partition).clearStorageData().catch(() => {})
    }
  })
  ipcMain.handle('pearpal-login:open', (_event, region) =>
    openAndAuthenticate(parent, region)
  )
  ipcMain.handle('pearpal-login:clear', (_event, region) =>
    clearLoginInformation(region)
  )
}

export function unregisterPearPalLoginIpc() {
  active=false; clearInterval(interval)
  if (mapMaskKeepAliveInterval) {
    clearInterval(mapMaskKeepAliveInterval)
    mapMaskKeepAliveInterval = undefined
  }
  for (const win of hidden) if (!win.isDestroyed()) win.destroy()
  ipcMain.removeHandler("journal:accounts"); ipcMain.removeHandler("journal:logout")
  ipcMain.removeHandler("journal:refresh"); ipcMain.removeHandler("journal:login")
  journalWindow?.destroy()
  ipcMain.removeHandler('pearpal-login:open')
  ipcMain.removeHandler('pearpal-login:clear')
  const window = loginWindowRef
  if (window && !window.isDestroyed()) window.destroy()
  loginWindowRef = null
  loginRegion = null
}
