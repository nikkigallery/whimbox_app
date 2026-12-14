export type PhotoFolderStats = {
  count: number
  size: number
}

export type PhotoUidEntry = {
  uid: string
  count: number
  size: number
  hasLowQuality: boolean
}

export type PhotoDirectoryScanResult = {
  ok: boolean
  gameDir: string
  uids: PhotoUidEntry[]
  screenshotStats: PhotoFolderStats
  error?: string
}

export type PhotoCustomOtherData = {
  nikkiLocX?: number
  nikkiLocY?: number
  nikkiLocZ?: number
  [key: string]: unknown
}

export type PhotoCustomData = {
  clothes?: Array<number | string>
  other?: PhotoCustomOtherData
  [key: string]: unknown
}

export type PhotoItem = {
  name: string
  url: string
  data: PhotoCustomData | null
  isRecycle: boolean
}

export type PhotoUidIndexResult = {
  uid: string
  monthMap: Record<string, Record<string, string[]>>
  recycleNames: string[]
  totalCount: number
}

export type ClothesItem = {
  gid: string
  name: string
  filename: string
  part: string
  level: number
}

export type PhotoTrashResult = {
  trashedCount: number
  failed: string[]
  highDelta: PhotoFolderStats
  screenshotDelta: PhotoFolderStats
}

export type PhotoAlbumSavedState = {
  gameDir: string
  defaultUid: string
}
