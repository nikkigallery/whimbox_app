import {
  type BrowserWindow,
  dialog,
  ipcMain,
  protocol,
  shell,
} from 'electron'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import Store from 'electron-store'
import log from 'electron-log/main.js'

import type {
  ClothesItem,
  PhotoAlbumSavedState,
  PhotoCustomData,
  PhotoDirectoryScanResult,
  PhotoFolderStats,
  PhotoItem,
  PhotoTrashResult,
  PhotoUidEntry,
  PhotoUidIndexResult,
} from 'shared/photo-album-types'
import { apiRequest } from './launcher-api'

export const PHOTO_PROTOCOL_SCHEME = 'whimbox-photo'

type PhotoAlbumStoreSchema = {
  gameDir: string
  defaultUid: string
  recycleByUid: Record<string, string[]>
  photoDataCache: Record<string, PhotoCustomData>
  clothesCache: {
    version: string
    updateTime: number
    clothesByGid: Record<string, ClothesItem>
  }
}

const store = new Store<PhotoAlbumStoreSchema>({
  name: 'photo-album',
  defaults: {
    gameDir: '',
    defaultUid: '',
    recycleByUid: {},
    photoDataCache: {},
    clothesCache: {
      version: '',
      updateTime: 0,
      clothesByGid: {},
    },
  },
})

const PHOTO_DATE_PREFIX_RE = /^(\d{4})_(\d{2})_(\d{2})/
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/
const CLOTHES_TTL_MS = 10 * 60 * 1000
const PARSE_BATCH_SIZE = 10

let ipcRegistered = false
let protocolRegistered = false

function resolveGameRoot(selectedDir: string): string | null {
  const cleaned = selectedDir.trim().replace(/^["']|["']$/g, '')
  if (!cleaned) return null
  const candidates = [
    cleaned,
    path.join(cleaned, 'InfinityNikki'),
    path.dirname(cleaned),
  ]
  for (const candidate of candidates) {
    const gamePlayPhotos = path.join(
      candidate,
      'X6Game',
      'Saved',
      'GamePlayPhotos',
    )
    if (
      fs.existsSync(gamePlayPhotos) &&
      fs.statSync(gamePlayPhotos).isDirectory()
    ) {
      return candidate
    }
  }
  return null
}

function parseGameDirFromIni(content: string): string {
  let inDownloadSection = false
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#') || line.startsWith(';')) continue
    if (line.startsWith('[') && line.endsWith(']')) {
      inDownloadSection = line.slice(1, -1).trim().toLowerCase() === 'download'
      continue
    }
    if (!inDownloadSection) continue
    const eqIndex = line.indexOf('=')
    if (eqIndex <= 0) continue
    const key = line.slice(0, eqIndex).trim().toLowerCase()
    if (key === 'gamedir') {
      return line.slice(eqIndex + 1).trim().replace(/^["']|["']$/g, '')
    }
  }
  return ''
}

function detectInstalledGameDir(): string {
  if (process.platform !== 'win32') return ''
  const localAppData =
    process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
  const configCandidates = [
    path.join(localAppData, 'InfinityNikki Launcher', 'config.ini'),
    path.join(localAppData, 'InfinityNikkiGlobal Launcher', 'config.ini'),
  ]
  for (const configPath of configCandidates) {
    if (!fs.existsSync(configPath)) continue
    try {
      const content = fs.readFileSync(configPath, 'utf8')
      const rawGameDir = parseGameDirFromIni(content)
      if (!rawGameDir) continue
      const resolved = resolveGameRoot(rawGameDir)
      if (resolved) {
        log.info(`[photo-album] auto-detected game dir from ${configPath}: ${resolved}`)
        return resolved
      }
    } catch (err) {
      log.warn(`[photo-album] failed to read ${configPath}:`, err)
    }
  }
  return ''
}

function getGamePlayPhotosDir(gameDir: string): string {
  return path.join(gameDir, 'X6Game', 'Saved', 'GamePlayPhotos')
}

function getScreenShotDir(gameDir: string): string {
  return path.join(gameDir, 'X6Game', 'Saved', 'ScreenShot')
}

function getHighQualityDir(gameDir: string, uid: string): string {
  return path.join(
    getGamePlayPhotosDir(gameDir),
    uid,
    'NikkiPhotos_HighQuality',
  )
}

function getLowQualityDir(gameDir: string, uid: string): string {
  return path.join(
    getGamePlayPhotosDir(gameDir),
    uid,
    'NikkiPhotos_LowQuality',
  )
}

function isSafePathSegment(segment: string): boolean {
  if (!segment || segment === '.' || segment === '..') return false
  return !segment.includes('/') && !segment.includes('\\')
}

function buildPhotoUrl(uid: string, name: string): string {
  return `${PHOTO_PROTOCOL_SCHEME}://photo/${encodeURIComponent(uid)}/${encodeURIComponent(name)}`
}

async function computeDirStats(dirPath: string): Promise<PhotoFolderStats> {
  const result: PhotoFolderStats = { count: 0, size: 0 }
  try {
    const entries = await fs.promises.readdir(dirPath, { withFileTypes: true })
    const fileStats = await Promise.all(
      entries
        .filter((entry) => entry.isFile())
        .map(async (entry) => {
          try {
            const st = await fs.promises.stat(path.join(dirPath, entry.name))
            return st.size
          } catch {
            return 0
          }
        }),
    )
    result.count = fileStats.length
    result.size = fileStats.reduce((sum, sz) => sum + sz, 0)
  } catch {
    // folder may not exist
  }
  return result
}

async function scanGameDirectory(
  rawDir: string,
): Promise<PhotoDirectoryScanResult> {
  const gameDir = resolveGameRoot(rawDir)
  if (!gameDir) {
    return {
      ok: false,
      gameDir: rawDir,
      uids: [],
      screenshotStats: { count: 0, size: 0 },
      error: '未找到 X6Game/Saved/GamePlayPhotos 目录，请选择正确的游戏安装位置',
    }
  }

  const gamePlayPhotosDir = getGamePlayPhotosDir(gameDir)
  const screenshotStats = await computeDirStats(getScreenShotDir(gameDir))
  const uids: PhotoUidEntry[] = []

  try {
    const entries = await fs.promises.readdir(gamePlayPhotosDir, {
      withFileTypes: true,
    })
    for (const entry of entries) {
      if (!entry.isDirectory() || !isSafePathSegment(entry.name)) continue
      const highDir = getHighQualityDir(gameDir, entry.name)
      const lowDir = getLowQualityDir(gameDir, entry.name)
      if (!fs.existsSync(highDir) || !fs.statSync(highDir).isDirectory()) {
        continue
      }
      const stats = await computeDirStats(highDir)
      const hasLowQuality =
        fs.existsSync(lowDir) && fs.statSync(lowDir).isDirectory()
      uids.push({
        uid: entry.name,
        count: stats.count,
        size: stats.size,
        hasLowQuality,
      })
    }
  } catch (error) {
    log.error('[photo-album] scanGameDirectory failed:', error)
    return {
      ok: false,
      gameDir,
      uids: [],
      screenshotStats,
      error: '读取相册目录失败，请确认目录权限',
    }
  }

  store.set('gameDir', gameDir)
  return {
    ok: true,
    gameDir,
    uids,
    screenshotStats,
  }
}

async function listUidPhotos(uid: string): Promise<PhotoUidIndexResult> {
  const gameDir = store.get('gameDir', '')
  if (!gameDir || !isSafePathSegment(uid)) {
    throw new Error('请先选择有效的游戏目录和 UID')
  }
  const highDir = getHighQualityDir(gameDir, uid)
  if (!fs.existsSync(highDir)) {
    throw new Error(`未找到 UID(${uid}) 的原图目录`)
  }

  store.set('defaultUid', uid)

  const entries = await fs.promises.readdir(highDir, { withFileTypes: true })
  const monthMap: Record<string, Record<string, string[]>> = {}
  const existingSet = new Set<string>()

  for (const entry of entries) {
    if (!entry.isFile()) continue
    const name = entry.name
    existingSet.add(name)
    const match = PHOTO_DATE_PREFIX_RE.exec(name)
    if (!match) continue
    const monthPrefix = `${match[1]}_${match[2]}`
    const day = match[3]
    if (!monthMap[monthPrefix]) monthMap[monthPrefix] = {}
    if (!monthMap[monthPrefix][day]) monthMap[monthPrefix][day] = []
    monthMap[monthPrefix][day].push(name)
  }

  for (const month of Object.keys(monthMap)) {
    for (const day of Object.keys(monthMap[month])) {
      monthMap[month][day].sort((a, b) => b.localeCompare(a))
    }
  }

  // 清理已经不存在于磁盘的回收站记录
  const recycleByUid = store.get('recycleByUid', {})
  const rawRecycle = recycleByUid[uid] ?? []
  const cleanedRecycle = rawRecycle.filter((name) => existingSet.has(name))
  if (cleanedRecycle.length !== rawRecycle.length) {
    recycleByUid[uid] = cleanedRecycle
    store.set('recycleByUid', recycleByUid)
  }

  return {
    uid,
    monthMap,
    recycleNames: cleanedRecycle,
    totalCount: existingSet.size,
  }
}

async function extractOrgDataFromFile(filePath: string): Promise<string | null> {
  const ext = path.extname(filePath).toLowerCase()
  if (ext !== '.jpg' && ext !== '.jpeg') return null
  try {
    const buffer = await fs.promises.readFile(filePath)
    if (buffer.byteLength < 0.1 * 1024 * 1024) return null

    const positions: number[] = []
    for (let i = 0; i < buffer.length - 1; i++) {
      if (buffer[i] === 0xff && buffer[i + 1] === 0xd9) {
        positions.push(i + 2)
      }
    }
    if (positions.length !== 2) return null

    const customDataStr = buffer
      .subarray(positions[0], positions[1] - 2)
      .toString('utf8')
    if (!BASE64_RE.test(customDataStr)) return null
    return customDataStr
  } catch {
    return null
  }
}

async function loadPhotosWithMetadata(
  uid: string,
  photoNames: string[],
): Promise<PhotoItem[]> {
  const gameDir = store.get('gameDir', '')
  if (!gameDir || !isSafePathSegment(uid)) {
    throw new Error('请先选择有效的游戏目录和 UID')
  }
  const highDir = getHighQualityDir(gameDir, uid)
  const recycleSet = new Set(store.get('recycleByUid', {})[uid] ?? [])
  const photoDataCache = { ...store.get('photoDataCache', {}) }
  let cacheDirty = false

  const resolvedMap = new Map<string, PhotoCustomData | null>()
  const toParse: Array<{ name: string; data: string }> = []

  for (const name of photoNames) {
    if (!isSafePathSegment(name)) continue
    const cacheKey = `${uid}/${name}`
    if (Object.hasOwn(photoDataCache, cacheKey)) {
      resolvedMap.set(name, photoDataCache[cacheKey])
      continue
    }
    const filePath = path.join(highDir, name)
    const orgData = await extractOrgDataFromFile(filePath)
    if (orgData) {
      toParse.push({ name, data: orgData })
    } else {
      resolvedMap.set(name, null)
    }
  }

  for (let i = 0; i < toParse.length; i += PARSE_BATCH_SIZE) {
    const batch = toParse.slice(i, i + PARSE_BATCH_SIZE)
    const resp = await apiRequest<{
      info?: Array<{ name: string; data: PhotoCustomData }>
    }>('/post/getseveralcustomdata', {
      method: 'POST',
      data: { uid, datas: batch },
      requireAuth: true,
    })
    for (const item of resp?.info ?? []) {
      const cacheKey = `${uid}/${item.name}`
      photoDataCache[cacheKey] = item.data
      resolvedMap.set(item.name, item.data)
      cacheDirty = true
    }
  }

  if (cacheDirty) {
    store.set('photoDataCache', photoDataCache)
  }

  const results: PhotoItem[] = []
  for (const name of photoNames) {
    if (!isSafePathSegment(name)) continue
    results.push({
      name,
      url: buildPhotoUrl(uid, name),
      data: resolvedMap.get(name) ?? null,
      isRecycle: recycleSet.has(name),
    })
  }
  results.sort((a, b) => b.name.localeCompare(a.name))
  return results
}

function setRecycleStatus(
  uid: string,
  photoName: string,
  inRecycle: boolean,
): string[] {
  const recycleByUid = { ...store.get('recycleByUid', {}) }
  const current = new Set(recycleByUid[uid] ?? [])
  if (inRecycle) {
    current.add(photoName)
  } else {
    current.delete(photoName)
  }
  const next = [...current]
  recycleByUid[uid] = next
  store.set('recycleByUid', recycleByUid)
  return next
}

async function trashPhotosToSystemRecycleBin(
  uid: string,
  photoNames: string[],
): Promise<PhotoTrashResult> {
  const gameDir = store.get('gameDir', '')
  if (!gameDir || !isSafePathSegment(uid)) {
    throw new Error('请先选择有效的游戏目录和 UID')
  }

  const highDir = getHighQualityDir(gameDir, uid)
  const lowDir = getLowQualityDir(gameDir, uid)
  const screenshotDir = getScreenShotDir(gameDir)

  const recycleByUid = { ...store.get('recycleByUid', {}) }
  const recycleSet = new Set(recycleByUid[uid] ?? [])
  const photoDataCache = { ...store.get('photoDataCache', {}) }

  let trashedCount = 0
  const failed: string[] = []
  const highDelta: PhotoFolderStats = { count: 0, size: 0 }
  const screenshotDelta: PhotoFolderStats = { count: 0, size: 0 }

  for (const name of photoNames) {
    if (!isSafePathSegment(name)) continue
    let highSucceeded = false
    const highPath = path.join(highDir, name)
    if (fs.existsSync(highPath)) {
      try {
        const st = await fs.promises.stat(highPath)
        await shell.trashItem(highPath)
        highDelta.count += 1
        highDelta.size += st.size
        highSucceeded = true
      } catch (err) {
        log.error(`[photo-album] trashItem high failed: ${highPath}`, err)
        failed.push(name)
      }
    } else {
      highSucceeded = true
    }

    const lowPath = path.join(lowDir, name)
    if (fs.existsSync(lowPath)) {
      try {
        await shell.trashItem(lowPath)
      } catch (err) {
        log.warn(`[photo-album] trashItem low failed: ${lowPath}`, err)
      }
    }

    const screenshotPath = path.join(screenshotDir, name)
    if (fs.existsSync(screenshotPath)) {
      try {
        const st = await fs.promises.stat(screenshotPath)
        await shell.trashItem(screenshotPath)
        screenshotDelta.count += 1
        screenshotDelta.size += st.size
      } catch (err) {
        log.warn(
          `[photo-album] trashItem screenshot failed: ${screenshotPath}`,
          err,
        )
      }
    }

    if (highSucceeded) {
      trashedCount += 1
      recycleSet.delete(name)
      delete photoDataCache[`${uid}/${name}`]
    }
  }

  recycleByUid[uid] = [...recycleSet]
  store.set('recycleByUid', recycleByUid)
  store.set('photoDataCache', photoDataCache)

  return {
    trashedCount,
    failed,
    highDelta,
    screenshotDelta,
  }
}

async function getClothesMap(): Promise<Record<string, ClothesItem>> {
  const cached = store.get('clothesCache', {
    version: '',
    updateTime: 0,
    clothesByGid: {},
  })
  const now = Date.now()
  const hasData = Object.keys(cached.clothesByGid ?? {}).length > 0

  if (hasData && now - (cached.updateTime ?? 0) <= CLOTHES_TTL_MS) {
    return cached.clothesByGid
  }

  try {
    let needUpdate = !hasData
    const versionRes = await apiRequest<{ version?: string }>(
      '/clothes/version',
      { method: 'GET' },
    )
    const remoteVersion = String(versionRes?.version ?? '')
    if (remoteVersion && remoteVersion !== cached.version) {
      needUpdate = true
    }

    if (!needUpdate) {
      store.set('clothesCache', { ...cached, updateTime: now })
      return cached.clothesByGid
    }

    const allRes = await apiRequest<{
      clothes?: Array<{
        gid: string | number
        name: string
        filename?: string
        part: string
        level?: number | string
      }>
    }>('/clothes/all', { method: 'GET' })

    const clothesByGid: Record<string, ClothesItem> = {}
    for (const item of allRes?.clothes ?? []) {
      const gid = String(item.gid)
      clothesByGid[gid] = {
        gid,
        name: item.name,
        filename: item.filename ?? '',
        part: item.part,
        level: Number(item.level ?? 0),
      }
    }
    store.set('clothesCache', {
      version: remoteVersion,
      updateTime: now,
      clothesByGid,
    })
    return clothesByGid
  } catch (err) {
    log.warn('[photo-album] failed to refresh clothes map:', err)
    if (hasData) return cached.clothesByGid
    throw err
  }
}

export function registerPhotoAlbumProtocol(): void {
  if (protocolRegistered) return
  protocolRegistered = true

  protocol.handle(PHOTO_PROTOCOL_SCHEME, async (request) => {
    try {
      const parsed = new URL(request.url)
      const segments = parsed.pathname.split('/').filter(Boolean)
      if (segments.length !== 2) {
        return new Response('Invalid path', { status: 400 })
      }
      const uid = decodeURIComponent(segments[0])
      const filename = decodeURIComponent(segments[1])
      if (!isSafePathSegment(uid) || !isSafePathSegment(filename)) {
        return new Response('Forbidden', { status: 403 })
      }
      const gameDir = store.get('gameDir', '')
      if (!gameDir) {
        return new Response('Game directory not set', { status: 404 })
      }
      const highDir = path.resolve(getHighQualityDir(gameDir, uid))
      const filePath = path.resolve(highDir, filename)
      if (!filePath.startsWith(highDir + path.sep)) {
        return new Response('Forbidden', { status: 403 })
      }
      if (!fs.existsSync(filePath)) {
        return new Response('Not found', { status: 404 })
      }
      const ext = path.extname(filePath).toLowerCase()
      const contentType =
        ext === '.png'
          ? 'image/png'
          : ext === '.webp'
            ? 'image/webp'
            : ext === '.bmp'
              ? 'image/bmp'
              : 'image/jpeg'
      const data = await fs.promises.readFile(filePath)
      return new Response(new Uint8Array(data), {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': 'private, max-age=3600',
        },
      })
    } catch (error) {
      log.error('[photo-album] protocol serve error:', error)
      return new Response('Internal error', { status: 500 })
    }
  })
}

export function registerPhotoAlbumIpc(window: BrowserWindow): void {
  if (ipcRegistered) return
  ipcRegistered = true

  ipcMain.handle('photo-album:get-state', (): PhotoAlbumSavedState => {
    let savedDir = store.get('gameDir', '')
    if (!savedDir || !resolveGameRoot(savedDir)) {
      const detected = detectInstalledGameDir()
      if (detected) {
        savedDir = detected
        store.set('gameDir', detected)
      }
    }
    return {
      gameDir: savedDir,
      defaultUid: store.get('defaultUid', ''),
    }
  })

  ipcMain.handle('photo-album:select-game-dir', async () => {
    const result = await dialog.showOpenDialog(window, {
      title: '选择无限暖暖游戏安装目录',
      properties: ['openDirectory'],
    })
    if (result.canceled || result.filePaths.length === 0) {
      return null
    }
    return scanGameDirectory(result.filePaths[0])
  })

  ipcMain.handle('photo-album:scan-directory', async (_event, dir?: string) => {
    let targetDir =
      typeof dir === 'string' && dir.trim() ? dir.trim() : store.get('gameDir', '')
    if (!targetDir || !resolveGameRoot(targetDir)) {
      const detected = detectInstalledGameDir()
      if (detected) {
        targetDir = detected
      }
    }
    if (!targetDir) {
      return {
        ok: false,
        gameDir: '',
        uids: [],
        screenshotStats: { count: 0, size: 0 },
      } satisfies PhotoDirectoryScanResult
    }
    return scanGameDirectory(targetDir)
  })

  ipcMain.handle('photo-album:list-uid-photos', async (_event, uid: string) => {
    return listUidPhotos(uid)
  })

  ipcMain.handle(
    'photo-album:load-photos',
    async (_event, uid: string, photoNames: string[]) => {
      return loadPhotosWithMetadata(uid, photoNames)
    },
  )

  ipcMain.handle(
    'photo-album:set-recycle',
    (_event, uid: string, photoName: string, inRecycle: boolean) => {
      return setRecycleStatus(uid, photoName, inRecycle)
    },
  )

  ipcMain.handle(
    'photo-album:trash-photos',
    async (_event, uid: string, photoNames: string[]) => {
      return trashPhotosToSystemRecycleBin(uid, photoNames)
    },
  )

  ipcMain.handle('photo-album:get-clothes-map', async () => {
    return getClothesMap()
  })

  ipcMain.handle(
    'photo-album:show-in-folder',
    (_event, uid: string, photoName: string) => {
      const gameDir = store.get('gameDir', '')
      if (!gameDir || !isSafePathSegment(uid) || !isSafePathSegment(photoName)) {
        return false
      }
      const filePath = path.join(getHighQualityDir(gameDir, uid), photoName)
      if (!fs.existsSync(filePath)) return false
      shell.showItemInFolder(filePath)
      return true
    },
  )
}
