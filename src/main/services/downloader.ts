import { app } from 'electron'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { dirname, join } from 'node:path'
import { EventEmitter } from 'node:events'
import { rename, rm } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'

export type DownloadProgress = {
  fileName: string
  progress: number
  downloaded: number
  total?: number
}

type DownloadStart = {
  fileName: string
  url: string
  md5?: string | null
}

type DownloadComplete = {
  fileName: string
  filePath: string
}

async function md5Of(path: string) {
  const hash = createHash('md5')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

export class Downloader extends EventEmitter {
  private downloadDir: string

  constructor() {
    super()
    const appDir = app.isPackaged ? dirname(process.execPath) : app.getAppPath()
    this.downloadDir = join(appDir, 'downloads')
    if (!existsSync(this.downloadDir)) {
      mkdirSync(this.downloadDir, { recursive: true })
    }
  }

  getDownloadDirectory() {
    return this.downloadDir
  }

  async downloadWheelPackage(options: DownloadStart) {
    const { url, fileName, md5 } = options
    this.emit('start', { fileName, url, md5 })
    return this.downloadFile(url, fileName, md5 ?? null)
  }

  async downloadFile(url: string, fileName: string, targetMd5: string | null = null) {
    const filePath = join(this.downloadDir, fileName)

    if (targetMd5 && existsSync(filePath) && await md5Of(filePath) === targetMd5) return filePath

    const partial = filePath + '.part'
    const request = new URL(url).protocol === 'https:' ? httpsRequest : httpRequest
    try {
      const response = await new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
        const req = request(url, resolve)
        req.setTimeout(60000, () => req.destroy(new Error('下载后端更新超时')))
        req.once('error', reject)
        req.end()
      })
      if (response.statusCode !== 200) {
        response.resume()
        throw new Error('下载失败，状态码: ' + response.statusCode)
      }
      const total = Number(response.headers['content-length']) || undefined
      let downloaded = 0
      let lastPercent = -1
      response.on('data', (chunk: Buffer) => {
        downloaded += chunk.length
        const progress = total ? Math.round(downloaded * 100 / total) : 0
        if (progress !== lastPercent) {
          lastPercent = progress
          this.emit('progress', { fileName, progress, downloaded, total } satisfies DownloadProgress)
        }
      })
      await pipeline(response, createWriteStream(partial))
      if (targetMd5 && await md5Of(partial) !== targetMd5) throw new Error('下载文件校验失败')
      await rename(partial, filePath)
      this.emit('complete', { fileName, filePath } satisfies DownloadComplete)
      return filePath
    } finally {
      await rm(partial, { force: true }).catch(() => {})
    }
  }
}

export const downloader = new Downloader()
