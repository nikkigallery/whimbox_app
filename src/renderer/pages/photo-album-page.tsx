import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  HardDrive,
  Images,
  LogIn,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"

import type {
  ClothesItem,
  PhotoFolderStats,
  PhotoItem,
  PhotoUidEntry,
} from "shared/photo-album-types"
import { Badge } from "renderer/components/ui/badge"
import { Button } from "renderer/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "renderer/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "renderer/components/ui/select"
import { Spinner } from "renderer/components/ui/spinner"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "renderer/components/ui/table"

const CLOTHES_IMAGE_BASE = "https://nikkigallery.vip/static/img/clothes/"

const PART_ORDER = [
  "set",
  "hair",
  "dress",
  "coat",
  "tops",
  "bottoms",
  "socks",
  "shoes",
  "accessory.hairdress",
  "accessory.hat",
  "accessory.eardress",
  "accessory.neckdress",
  "accessory.wristdress",
  "accessory.choker",
  "accessory.gloves",
  "accessory.facedress",
  "accessory.chestdress",
  "accessory.hangdress",
  "accessory.backdress",
  "accessory.ring",
  "accessory.armdress",
  "accessory.handdress",
  "accessory.cap",
  "makeup.base",
  "makeup.eyebrow",
  "makeup.eyelash",
  "makeup.eyelens",
  "makeup.lip",
  "makeup.skin",
  "makeup.full",
  "bless.head",
  "bless.hand",
  "bless.foot",
  "ability",
  "weapon",
  "unknown",
]

type SortType = "time" | "clothes" | "location"

type PhotoAlbumPageProps = {
  authStateVersion?: number
  onLogin: () => void
}

function formatMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split("_")
  return year && month ? `${year}年${month}月` : monthKey
}

function formatSizeMB(bytes: number): string {
  return `${(Math.max(0, bytes) / (1024 * 1024)).toFixed(2)} MB`
}

function formatClothesDisplayName(item: ClothesItem): string {
  if (item.level === 0) return item.name
  if (item.level === 1) return `${item.name} | 焕新`
  return `${item.name} | 进化${item.level - 1}`
}

function resolvePrimaryClothes(
  photo: PhotoItem,
  clothesMap: Record<string, ClothesItem>
): ClothesItem {
  const gids = photo.data?.clothes
  if (!Array.isArray(gids) || gids.length === 0) {
    return {
      gid: "__missing__",
      name: "参数丢失",
      filename: "",
      part: "unknown",
      level: 0,
    }
  }
  const items: ClothesItem[] = gids.map((rawGid) => {
    const gid = String(rawGid)
    return (
      clothesMap[gid] ?? {
        gid,
        name: "未更新服饰",
        filename: "",
        part: "unknown",
        level: 0,
      }
    )
  })
  items.sort((a, b) => {
    const idxA = PART_ORDER.indexOf(a.part)
    const idxB = PART_ORDER.indexOf(b.part)
    return (idxA === -1 ? 999 : idxA) - (idxB === -1 ? 999 : idxB)
  })
  const primary = items.find(
    (item) => item.part === "dress" || item.part === "tops"
  )
  return (
    primary ?? {
      gid: "__other__",
      name: items[0]?.name || "未识别服饰",
      filename: items[0]?.filename || "",
      part: items[0]?.part || "unknown",
      level: items[0]?.level ?? 0,
    }
  )
}

function resolveLocationGroup(photo: PhotoItem): string {
  const other = photo.data?.other
  if (
    !other ||
    typeof other.nikkiLocX !== "number" ||
    typeof other.nikkiLocY !== "number" ||
    typeof other.nikkiLocZ !== "number"
  ) {
    return "参数丢失"
  }
  const x = Math.trunc(other.nikkiLocX / 100)
  const y = Math.trunc(other.nikkiLocY / 100)
  const z = Math.trunc(other.nikkiLocZ / 100)
  return `${x}_${y}_${z}`
}

function ClothesHeader({ item }: { item: ClothesItem }) {
  return (
    <div className="mb-2.5 flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-1.5 dark:border-slate-700/80 dark:bg-slate-800/60">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white dark:bg-slate-900">
        {item.filename ? (
          <img
            src={`${CLOTHES_IMAGE_BASE}${item.filename}`}
            alt={item.name}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <AlertTriangle className="h-4 w-4 text-amber-500" />
        )}
      </div>
      <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
        {formatClothesDisplayName(item)}
      </span>
    </div>
  )
}

function PhotoGrid({
  photos,
  inTrash = false,
  onPreview,
  onMoveToRecycle,
  onRestore,
  onTrashSingle,
  onShowInFolder,
}: {
  photos: PhotoItem[]
  inTrash?: boolean
  onPreview: (photos: PhotoItem[], index: number, fromTrash: boolean) => void
  onMoveToRecycle?: (photo: PhotoItem) => void
  onRestore?: (photo: PhotoItem) => void
  onTrashSingle?: (photo: PhotoItem) => void
  onShowInFolder: (photo: PhotoItem) => void
}) {
  if (photos.length === 0) {
    return (
      <div className="flex h-36 items-center justify-center text-sm text-slate-400">
        暂无照片
      </div>
    )
  }

  return (
    <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-3 xl:grid-cols-4">
      {photos.map((photo, index) => (
        <div
          key={photo.name}
          className="group flex flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs transition hover:border-pink-300 hover:shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:hover:border-pink-700/70"
        >
          <button
            type="button"
            onClick={() => onPreview(photos, index, inTrash)}
            className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 focus:outline-none dark:bg-slate-950"
          >
            <img
              src={photo.url}
              alt={photo.name}
              loading="lazy"
              className="h-full w-full object-contain transition duration-200 group-hover:scale-[1.02]"
            />
          </button>
          <div className="flex items-center justify-between gap-1.5 border-t border-slate-100 px-2.5 py-1.5 dark:border-slate-800">
            <span
              className="min-w-0 flex-1 truncate text-xs text-slate-600 dark:text-slate-300"
              title={photo.name}
            >
              {photo.name}
            </span>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                title="在文件夹中显示"
                onClick={() => onShowInFolder(photo)}
                className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <FolderOpen className="h-3.5 w-3.5" />
              </button>
              {inTrash ? (
                <>
                  <button
                    type="button"
                    title="恢复到相册"
                    onClick={() => onRestore?.(photo)}
                    className="flex h-6 w-6 items-center justify-center rounded-md text-emerald-600 transition hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-500/15"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="移入系统回收站"
                    onClick={() => onTrashSingle?.(photo)}
                    className="flex h-6 w-6 items-center justify-center rounded-md text-rose-500 transition hover:bg-rose-50 dark:hover:bg-rose-500/15"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  title="加入待删除"
                  onClick={() => onMoveToRecycle?.(photo)}
                  className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-500 dark:hover:bg-rose-500/15"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

export function PhotoAlbumPage({
  authStateVersion = 0,
  onLogin,
}: PhotoAlbumPageProps) {
  const [authChecked, setAuthChecked] = useState(false)
  const [isLoggedIn, setIsLoggedIn] = useState(false)

  const [gameDir, setGameDir] = useState("")
  const [uids, setUids] = useState<PhotoUidEntry[]>([])
  const [screenshotStats, setScreenshotStats] = useState<PhotoFolderStats>({
    count: 0,
    size: 0,
  })
  const [targetUid, setTargetUid] = useState("")
  const [monthMap, setMonthMap] = useState<
    Record<string, Record<string, string[]>>
  >({})
  const [recycleNames, setRecycleNames] = useState<string[]>([])
  const [selectedMonth, setSelectedMonth] = useState("")
  const [selectedDay, setSelectedDay] = useState("")
  const [sortType, setSortType] = useState<SortType>("time")

  const [scanning, setScanning] = useState(false)
  const [loadingPhotos, setLoadingPhotos] = useState(false)
  const [dailyPhotos, setDailyPhotos] = useState<PhotoItem[]>([])
  const [clothesMap, setClothesMap] = useState<Record<string, ClothesItem>>({})

  // 弹窗状态
  const [statsDialogOpen, setStatsDialogOpen] = useState(false)
  const [recycleDialogOpen, setRecycleDialogOpen] = useState(false)
  const [recycleLoading, setRecycleLoading] = useState(false)
  const [recyclePhotos, setRecyclePhotos] = useState<PhotoItem[]>([])
  const [trashConfirmTarget, setTrashConfirmTarget] = useState<
    { mode: "single"; photo: PhotoItem } | { mode: "all" } | null
  >(null)
  const [trashing, setTrashing] = useState(false)

  // 大图预览 Lightbox 状态
  const [viewer, setViewer] = useState<{
    photos: PhotoItem[]
    index: number
    fromTrash: boolean
  } | null>(null)
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)

  const recycleSet = useMemo(() => new Set(recycleNames), [recycleNames])

  const loadDayPhotos = useCallback(
    async (uid: string, month: string, day: string, mapObj: Record<string, Record<string, string[]>>) => {
      const names = mapObj[month]?.[day] ?? []
      setSelectedMonth(month)
      setSelectedDay(day)
      if (names.length === 0) {
        setDailyPhotos([])
        return
      }
      setLoadingPhotos(true)
      try {
        const items = await window.App.photoAlbum.loadPhotos(uid, names)
        setDailyPhotos(items)
      } catch (err) {
        const msg = err instanceof Error ? err.message : "加载照片失败"
        if (msg.includes("401") || msg.includes("登录")) {
          toast.error("登录已失效，请重新登录")
          setIsLoggedIn(false)
        } else {
          toast.error(msg)
        }
        setDailyPhotos([])
      } finally {
        setLoadingPhotos(false)
      }
    },
    []
  )

  const selectUid = useCallback(
    async (uid: string, preserveDate?: { month: string; day: string }) => {
      setTargetUid(uid)
      setDailyPhotos([])
      try {
        const indexed = await window.App.photoAlbum.listUidPhotos(uid)
        setMonthMap(indexed.monthMap)
        setRecycleNames(indexed.recycleNames)

        const months = Object.keys(indexed.monthMap).sort((a, b) =>
          b.localeCompare(a)
        )
        if (months.length === 0) {
          setSelectedMonth("")
          setSelectedDay("")
          toast.warning("该 UID 下未找到符合日期格式的照片")
          return
        }

        const nextMonth =
          preserveDate?.month && indexed.monthMap[preserveDate.month]
            ? preserveDate.month
            : months[0]
        const days = Object.keys(indexed.monthMap[nextMonth]).sort((a, b) =>
          b.localeCompare(a)
        )
        const nextDay =
          preserveDate?.day && indexed.monthMap[nextMonth][preserveDate.day]
            ? preserveDate.day
            : days[0]

        if (nextMonth && nextDay) {
          await loadDayPhotos(uid, nextMonth, nextDay, indexed.monthMap)
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "读取相册列表失败")
      }
    },
    [loadDayPhotos]
  )

  const scanAndLoadDirectory = useCallback(
    async (
      dir?: string,
      preferredUid?: string,
      preserveDate?: { month: string; day: string }
    ) => {
      setScanning(true)
      try {
        const res = await window.App.photoAlbum.scanDirectory(dir)
        if (!res.ok) {
          if (res.error) toast.error(res.error)
          setUids([])
          setTargetUid("")
          setMonthMap({})
          setDailyPhotos([])
          return
        }
        setGameDir(res.gameDir)
        setUids(res.uids)
        setScreenshotStats(res.screenshotStats)

        const uidList = res.uids.map((item) => item.uid)
        const nextUid =
          preferredUid && uidList.includes(preferredUid)
            ? preferredUid
            : uidList[0] ?? ""
        if (nextUid) {
          await selectUid(nextUid, preserveDate)
        } else {
          setTargetUid("")
          setMonthMap({})
          setDailyPhotos([])
        }
      } finally {
        setScanning(false)
      }
    },
    [selectUid]
  )

  // 检查登录态并自动初始化已记住的游戏目录 & 服装字典
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const authState = await window.App.launcher.getAuthState()
        const loggedIn = Boolean(authState?.user)
        if (cancelled) return
        setIsLoggedIn(loggedIn)
        setAuthChecked(true)
        if (!loggedIn) return

        // 后台拉取服装字典缓存
        window.App.photoAlbum
          .getClothesMap()
          .then((map) => {
            if (!cancelled) setClothesMap(map)
          })
          .catch(() => {
            // ignore transient failure; will retry on clothes sort
          })

        const saved = await window.App.photoAlbum.getState()
        if (cancelled) return
        if (saved.gameDir) {
          setGameDir(saved.gameDir)
          await scanAndLoadDirectory(saved.gameDir, saved.defaultUid)
        }
      } catch {
        if (!cancelled) {
          setIsLoggedIn(false)
          setAuthChecked(true)
        }
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authStateVersion])

  // 切换到按服装排序时若服装字典未就绪，补拉一次
  useEffect(() => {
    if (
      sortType !== "clothes" ||
      !isLoggedIn ||
      Object.keys(clothesMap).length > 0
    ) {
      return
    }
    void window.App.photoAlbum
      .getClothesMap()
      .then(setClothesMap)
      .catch(() => {
        toast.error("获取服装字典失败，部分服装可能显示为未更新")
      })
  }, [sortType, isLoggedIn, clothesMap])

  // 大图预览键盘导航
  useEffect(() => {
    if (!viewer) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        setViewer(null)
      } else if (event.key === "ArrowLeft") {
        setViewer((prev) => {
          if (!prev || prev.photos.length <= 1) return prev
          return {
            ...prev,
            index: (prev.index - 1 + prev.photos.length) % prev.photos.length,
          }
        })
        setZoom(1)
        setRotation(0)
      } else if (event.key === "ArrowRight") {
        setViewer((prev) => {
          if (!prev || prev.photos.length <= 1) return prev
          return {
            ...prev,
            index: (prev.index + 1) % prev.photos.length,
          }
        })
        setZoom(1)
        setRotation(0)
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [viewer])

  const handleSelectGameDir = async () => {
    setScanning(true)
    try {
      const res = await window.App.photoAlbum.selectGameDir()
      if (!res) return
      if (!res.ok) {
        toast.error(res.error || "这不是有效的无限暖暖游戏目录")
        return
      }
      setGameDir(res.gameDir)
      setUids(res.uids)
      setScreenshotStats(res.screenshotStats)
      const saved = await window.App.photoAlbum.getState()
      const uidList = res.uids.map((item) => item.uid)
      const nextUid =
        saved.defaultUid && uidList.includes(saved.defaultUid)
          ? saved.defaultUid
          : uidList[0] ?? ""
      if (nextUid) {
        await selectUid(nextUid)
      } else {
        setTargetUid("")
        setMonthMap({})
        setDailyPhotos([])
        toast.warning("该目录下未找到任何玩家相册")
      }
    } finally {
      setScanning(false)
    }
  }

  const handleRefresh = () => {
    if (!gameDir) return
    void scanAndLoadDirectory(gameDir, targetUid, {
      month: selectedMonth,
      day: selectedDay,
    })
  }

  const availableMonths = useMemo(
    () => Object.keys(monthMap).sort((a, b) => b.localeCompare(a)),
    [monthMap]
  )

  const daysInSelectedMonth = useMemo(() => {
    if (!selectedMonth || !monthMap[selectedMonth]) return []
    return Object.keys(monthMap[selectedMonth]).sort((a, b) =>
      b.localeCompare(a)
    )
  }, [monthMap, selectedMonth])

  const handleMonthChange = (month: string) => {
    const days = Object.keys(monthMap[month] ?? {}).sort((a, b) =>
      b.localeCompare(a)
    )
    if (days.length > 0 && targetUid) {
      void loadDayPhotos(targetUid, month, days[0], monthMap)
    } else {
      setSelectedMonth(month)
      setSelectedDay("")
      setDailyPhotos([])
    }
  }

  const visibleDailyPhotos = useMemo(
    () => dailyPhotos.filter((photo) => !recycleSet.has(photo.name)),
    [dailyPhotos, recycleSet]
  )

  const clothesGroups = useMemo(() => {
    if (sortType !== "clothes") return []
    const groupMap = new Map<
      string,
      { item: ClothesItem; photos: PhotoItem[] }
    >()
    for (const photo of visibleDailyPhotos) {
      const primary = resolvePrimaryClothes(photo, clothesMap)
      const existing = groupMap.get(primary.gid)
      if (existing) {
        existing.photos.push(photo)
      } else {
        groupMap.set(primary.gid, { item: primary, photos: [photo] })
      }
    }
    return [...groupMap.values()]
  }, [sortType, visibleDailyPhotos, clothesMap])

  const locationGroups = useMemo(() => {
    if (sortType !== "location") return []
    const groupMap = new Map<string, PhotoItem[]>()
    for (const photo of visibleDailyPhotos) {
      const loc = resolveLocationGroup(photo)
      const list = groupMap.get(loc)
      if (list) list.push(photo)
      else groupMap.set(loc, [photo])
    }
    return [...groupMap.entries()]
  }, [sortType, visibleDailyPhotos])

  const currentUidStats = useMemo(
    () => uids.find((item) => item.uid === targetUid) ?? null,
    [uids, targetUid]
  )

  const statsTableRows = useMemo(() => {
    const rows = uids.map((item) => ({
      name: `UID: ${item.uid}`,
      count: `${item.count} 张`,
      size: formatSizeMB(item.size),
    }))
    rows.push({
      name: "ScreenShot（截图文件夹）",
      count: `${screenshotStats.count} 张`,
      size: formatSizeMB(screenshotStats.size),
    })
    return rows
  }, [uids, screenshotStats])

  const handleMoveToRecycle = async (photo: PhotoItem) => {
    if (!targetUid) return
    const next = await window.App.photoAlbum.setRecycle(
      targetUid,
      photo.name,
      true
    )
    setRecycleNames(next)
    toast.success("照片已加入待删除列表")
    // 如果在预览模式，移除当前照片
    setViewer((prev) => {
      if (!prev || prev.fromTrash) return prev
      const remaining = prev.photos.filter((item) => item.name !== photo.name)
      if (remaining.length === 0) return null
      return {
        ...prev,
        photos: remaining,
        index: Math.min(prev.index, remaining.length - 1),
      }
    })
  }

  const handleRestoreFromRecycle = async (photo: PhotoItem) => {
    if (!targetUid) return
    const next = await window.App.photoAlbum.setRecycle(
      targetUid,
      photo.name,
      false
    )
    setRecycleNames(next)
    setRecyclePhotos((prev) => prev.filter((item) => item.name !== photo.name))
    toast.success("照片已恢复")
    setViewer((prev) => {
      if (!prev || !prev.fromTrash) return prev
      const remaining = prev.photos.filter((item) => item.name !== photo.name)
      if (remaining.length === 0) return null
      return {
        ...prev,
        photos: remaining,
        index: Math.min(prev.index, remaining.length - 1),
      }
    })
  }

  const openRecycleDialog = async () => {
    setRecycleDialogOpen(true)
    if (!targetUid || recycleNames.length === 0) {
      setRecyclePhotos([])
      return
    }
    setRecycleLoading(true)
    try {
      const items = await window.App.photoAlbum.loadPhotos(
        targetUid,
        recycleNames
      )
      setRecyclePhotos(items)
    } catch {
      toast.error("加载待删除照片失败")
    } finally {
      setRecycleLoading(false)
    }
  }

  const executeTrashToSystem = async () => {
    if (!targetUid || !trashConfirmTarget) return
    const names =
      trashConfirmTarget.mode === "single"
        ? [trashConfirmTarget.photo.name]
        : [...recycleNames]
    if (names.length === 0) {
      setTrashConfirmTarget(null)
      return
    }
    setTrashing(true)
    try {
      const res = await window.App.photoAlbum.trashPhotos(targetUid, names)
      const trashedSet = new Set(
        names.filter((name) => !res.failed.includes(name))
      )
      setRecycleNames((prev) => prev.filter((name) => !trashedSet.has(name)))
      setRecyclePhotos((prev) =>
        prev.filter((item) => !trashedSet.has(item.name))
      )
      setDailyPhotos((prev) =>
        prev.filter((item) => !trashedSet.has(item.name))
      )
      setMonthMap((prev) => {
        const next: Record<string, Record<string, string[]>> = {}
        for (const [m, days] of Object.entries(prev)) {
          const nextDays: Record<string, string[]> = {}
          for (const [d, list] of Object.entries(days)) {
            const kept = list.filter((name) => !trashedSet.has(name))
            if (kept.length > 0) nextDays[d] = kept
          }
          if (Object.keys(nextDays).length > 0) next[m] = nextDays
        }
        return next
      })
      setUids((prev) =>
        prev.map((entry) =>
          entry.uid === targetUid
            ? {
                ...entry,
                count: Math.max(0, entry.count - res.highDelta.count),
                size: Math.max(0, entry.size - res.highDelta.size),
              }
            : entry
        )
      )
      setScreenshotStats((prev) => ({
        count: Math.max(0, prev.count - res.screenshotDelta.count),
        size: Math.max(0, prev.size - res.screenshotDelta.size),
      }))
      setViewer((prev) => {
        if (!prev) return null
        const remaining = prev.photos.filter(
          (item) => !trashedSet.has(item.name)
        )
        if (remaining.length === 0) return null
        return {
          ...prev,
          photos: remaining,
          index: Math.min(prev.index, remaining.length - 1),
        }
      })
      setTrashConfirmTarget(null)
      if (res.failed.length > 0) {
        toast.warning(
          `已将 ${res.trashedCount} 张照片移入系统回收站，${res.failed.length} 张失败`
        )
      } else {
        toast.success(`已将 ${res.trashedCount} 张照片移入系统回收站`)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "移入系统回收站失败")
    } finally {
      setTrashing(false)
    }
  }

  const handleOpenPreview = (
    photos: PhotoItem[],
    index: number,
    fromTrash: boolean
  ) => {
    setZoom(1)
    setRotation(0)
    setViewer({ photos, index, fromTrash })
  }

  const handleShowInFolder = (photo: PhotoItem) => {
    if (!targetUid) return
    void window.App.photoAlbum.showInFolder(targetUid, photo.name)
  }

  // 登录态检查中
  if (!authChecked) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-400">
        <Spinner className="size-4" />
        正在检查登录状态...
      </div>
    )
  }

  // 未登录拦截提示
  if (!isLoggedIn) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="flex max-w-md flex-col items-center gap-4 rounded-2xl border border-pink-100/80 bg-white/95 p-8 text-center shadow-sm dark:border-pink-500/20 dark:bg-slate-900/90">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-pink-50 text-pink-500 dark:bg-pink-500/15 dark:text-pink-300">
            <Images className="h-7 w-7" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              请先登录暖暖照相馆账号
            </h2>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
              相册管理支持按时间、服装、地点整理游戏照片，并同步清理高画质/低画质/截图目录。照片参数解析需登录后使用。
            </p>
          </div>
          <Button
            type="button"
            onClick={onLogin}
            className="rounded-xl bg-pink-500 px-6 text-white hover:bg-pink-600"
          >
            <LogIn className="h-4 w-4" />
            立即登录
          </Button>
        </div>
      </div>
    )
  }

  const activeViewerPhoto = viewer ? viewer.photos[viewer.index] : null

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      {/* 顶部工具栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-pink-100/80 bg-white/95 px-4 py-3 shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            相册管理
          </h1>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={scanning}
            onClick={() => void handleSelectGameDir()}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            {gameDir ? "切换游戏目录" : "选择游戏安装位置"}
          </Button>
          {gameDir ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={scanning}
              onClick={handleRefresh}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${scanning ? "animate-spin" : ""}`}
              />
              刷新相册
            </Button>
          ) : null}
          {uids.length > 0 ? (
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-slate-500">UID</span>
              <Select
                value={targetUid}
                onValueChange={(value) => void selectUid(value)}
              >
                <SelectTrigger
                  size="sm"
                  className="w-44 bg-white dark:bg-slate-900"
                >
                  <SelectValue placeholder="选择 UID" />
                </SelectTrigger>
                <SelectContent>
                  {uids.map((item) => (
                    <SelectItem key={item.uid} value={item.uid}>
                      {item.uid}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {currentUidStats ? (
            <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-1.5 text-xs text-slate-600 dark:bg-slate-800/80 dark:text-slate-300">
              <span>
                照片{" "}
                <strong className="text-slate-900 dark:text-white">
                  {currentUidStats.count}
                </strong>{" "}
                张
              </span>
              <span className="text-slate-300 dark:text-slate-600">|</span>
              <span>
                占用{" "}
                <strong className="text-slate-900 dark:text-white">
                  {formatSizeMB(currentUidStats.size)}
                </strong>
              </span>
              <button
                type="button"
                title="查看各目录空间统计"
                onClick={() => setStatsDialogOpen(true)}
                className="ml-1 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-pink-600 transition hover:bg-pink-50 dark:text-pink-300 dark:hover:bg-pink-500/15"
              >
                <HardDrive className="h-3.5 w-3.5" />
                详情
              </button>
            </div>
          ) : null}

          {targetUid ? (
            <Select
              value={sortType}
              onValueChange={(value) => setSortType(value as SortType)}
            >
              <SelectTrigger
                size="sm"
                className="w-32 bg-white dark:bg-slate-900"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="time">按时间排序</SelectItem>
                <SelectItem value="clothes">按服装排序</SelectItem>
                <SelectItem value="location">按地点排序</SelectItem>
              </SelectContent>
            </Select>
          ) : null}
        </div>
      </div>

      {/* 主体区域 */}
      {!gameDir || uids.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-pink-100/80 bg-white/95 p-8 text-center shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
          {scanning ? (
            <div className="flex items-center gap-2 text-sm text-slate-400">
              <Spinner className="size-4" />
              正在扫描游戏相册目录...
            </div>
          ) : (
            <>
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-pink-50 text-pink-500 dark:bg-pink-500/15 dark:text-pink-300">
                <FolderOpen className="h-7 w-7" />
              </div>
              <div className="max-w-md">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                  {gameDir
                    ? "当前目录未扫描到游戏相册"
                    : "请选择无限暖暖的游戏安装位置"}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  可在叠纸启动器中查看游戏安装路径，选择包含{" "}
                  <code className="rounded bg-slate-100 px-1 py-0.5 dark:bg-slate-800">
                    X6Game
                  </code>{" "}
                  的目录（支持 C:\Program Files 下的安装目录）。
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleSelectGameDir()}
                className="mt-1 rounded-xl bg-pink-500 text-white hover:bg-pink-600"
              >
                <FolderOpen className="h-4 w-4" />
                选择游戏安装位置
              </Button>
            </>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 gap-3">
          {/* 左侧：月份 + 日期导航 + 回收站入口 */}
          <div className="flex w-40 shrink-0 flex-col overflow-hidden rounded-2xl border border-pink-100/80 bg-white/95 p-2.5 shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
            <Select
              value={selectedMonth}
              onValueChange={handleMonthChange}
              disabled={availableMonths.length === 0}
            >
              <SelectTrigger
                size="sm"
                className="w-full bg-white text-xs dark:bg-slate-900"
              >
                <SelectValue placeholder="选择月份" />
              </SelectTrigger>
              <SelectContent>
                {availableMonths.map((month) => (
                  <SelectItem key={month} value={month}>
                    {formatMonthLabel(month)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto pr-0.5">
              {daysInSelectedMonth.map((day) => {
                const count = (monthMap[selectedMonth]?.[day] ?? []).filter(
                  (name) => !recycleSet.has(name)
                ).length
                const active = selectedDay === day
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() =>
                      void loadDayPhotos(targetUid, selectedMonth, day, monthMap)
                    }
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                      active
                        ? "bg-pink-50 text-pink-600 dark:bg-pink-500/20 dark:text-pink-300"
                        : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/70"
                    }`}
                  >
                    <span>{day}日</span>
                    <span
                      className={
                        active ? "text-pink-500" : "text-slate-400"
                      }
                    >
                      {count}张
                    </span>
                  </button>
                )
              })}
            </div>

            <div className="mt-2 border-t border-slate-100 pt-2 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void openRecycleDialog()}
                className="w-full justify-between text-xs"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                  待删除
                </span>
                <Badge
                  variant="secondary"
                  className="px-1.5 py-0 text-[11px] font-normal"
                >
                  {recycleNames.length}
                </Badge>
              </Button>
            </div>
          </div>

          {/* 右侧：照片展示区 */}
          <div className="min-h-0 flex-1 overflow-y-auto rounded-2xl border border-pink-100/80 bg-white/95 p-4 shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
            {loadingPhotos ? (
              <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-400">
                <Spinner className="size-4" />
                正在加载并解析当日照片参数...
              </div>
            ) : sortType === "time" ? (
              <PhotoGrid
                photos={visibleDailyPhotos}
                onPreview={handleOpenPreview}
                onMoveToRecycle={(photo) => void handleMoveToRecycle(photo)}
                onShowInFolder={handleShowInFolder}
              />
            ) : sortType === "clothes" ? (
              clothesGroups.length === 0 ? (
                <div className="flex h-36 items-center justify-center text-sm text-slate-400">
                  暂无照片
                </div>
              ) : (
                <div className="flex flex-col gap-6">
                  {clothesGroups.map((group) => (
                    <div key={group.item.gid}>
                      <ClothesHeader item={group.item} />
                      <PhotoGrid
                        photos={group.photos}
                        onPreview={handleOpenPreview}
                        onMoveToRecycle={(photo) =>
                          void handleMoveToRecycle(photo)
                        }
                        onShowInFolder={handleShowInFolder}
                      />
                    </div>
                  ))}
                </div>
              )
            ) : locationGroups.length === 0 ? (
              <div className="flex h-36 items-center justify-center text-sm text-slate-400">
                暂无照片
              </div>
            ) : (
              <div className="flex flex-col gap-6">
                {locationGroups.map(([loc, groupPhotos]) => (
                  <div key={loc}>
                    <div className="mb-2.5 flex items-center gap-2">
                      <Badge variant="outline" className="text-xs font-medium">
                        坐标：{loc}
                      </Badge>
                      <span className="text-xs text-slate-400">
                        {groupPhotos.length} 张
                      </span>
                    </div>
                    <PhotoGrid
                      photos={groupPhotos}
                      onPreview={handleOpenPreview}
                      onMoveToRecycle={(photo) =>
                        void handleMoveToRecycle(photo)
                      }
                      onShowInFolder={handleShowInFolder}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 目录容量统计弹窗 */}
      <Dialog open={statsDialogOpen} onOpenChange={setStatsDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>相册目录空间统计</DialogTitle>
          </DialogHeader>
          <p className="truncate text-xs text-slate-400" title={gameDir}>
            游戏目录：{gameDir}
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>文件夹</TableHead>
                <TableHead>照片数量</TableHead>
                <TableHead>占用空间</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {statsTableRows.map((row) => (
                <TableRow key={row.name}>
                  <TableCell className="font-medium">{row.name}</TableCell>
                  <TableCell>{row.count}</TableCell>
                  <TableCell>{row.size}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </DialogContent>
      </Dialog>

      {/* 待删除弹窗 */}
      <Dialog open={recycleDialogOpen} onOpenChange={setRecycleDialogOpen}>
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>待删除（{recycleNames.length}）</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            确认清理后，将同步把 HighQuality、LowQuality、ScreenShot 三个目录中对应的同名照片移入 Windows 系统回收站（可在系统回收站中找回）。
          </p>
          <div className="min-h-0 flex-1 overflow-y-auto py-2">
            {recycleLoading ? (
              <div className="flex h-40 items-center justify-center gap-2 text-sm text-slate-400">
                <Spinner className="size-4" />
                正在加载待删除照片...
              </div>
            ) : (
              <PhotoGrid
                photos={recyclePhotos}
                inTrash
                onPreview={handleOpenPreview}
                onRestore={(photo) => void handleRestoreFromRecycle(photo)}
                onTrashSingle={(photo) =>
                  setTrashConfirmTarget({ mode: "single", photo })
                }
                onShowInFolder={handleShowInFolder}
              />
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRecycleDialogOpen(false)}
            >
              关闭
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={recycleNames.length === 0 || trashing}
              onClick={() => setTrashConfirmTarget({ mode: "all" })}
            >
              <Trash2 className="h-4 w-4" />
              全部移入系统回收站
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 移入系统回收站确认弹窗 */}
      <Dialog
        open={trashConfirmTarget !== null}
        onOpenChange={(open) => {
          if (!open && !trashing) setTrashConfirmTarget(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>移入系统回收站</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {trashConfirmTarget?.mode === "single"
              ? `确定要将「${trashConfirmTarget.photo.name}」移入 Windows 系统回收站吗？将同步处理 HighQuality、LowQuality 与 ScreenShot 中的对应文件。`
              : `确定要将「待删除」中的全部 ${recycleNames.length} 张照片移入 Windows 系统回收站吗？将同步处理 HighQuality、LowQuality 与 ScreenShot 中的对应文件。`}
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={trashing}
              onClick={() => setTrashConfirmTarget(null)}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={trashing}
              onClick={() => void executeTrashToSystem()}
            >
              {trashing ? "处理中..." : "确定移入回收站"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 大图预览 Lightbox */}
      {viewer && activeViewerPhoto ? (
        <div className="fixed inset-0 z-[100] flex flex-col bg-black/88 backdrop-blur-xs">
          {/* 顶部栏 */}
          <div className="flex items-center justify-between px-5 py-3 text-white">
            <div className="flex items-center gap-3 text-sm">
              <span className="font-medium">{activeViewerPhoto.name}</span>
              <span className="text-xs text-white/60">
                {viewer.index + 1} / {viewer.photos.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setViewer(null)}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
              title="关闭 (Esc)"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* 图片主体 */}
          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden px-14">
            {viewer.photos.length > 1 ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1)
                    setRotation(0)
                    setViewer((prev) =>
                      prev
                        ? {
                            ...prev,
                            index:
                              (prev.index - 1 + prev.photos.length) %
                              prev.photos.length,
                          }
                        : null
                    )
                  }}
                  className="absolute left-4 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/12 text-white transition hover:bg-white/25"
                  title="上一张 (←)"
                >
                  <ChevronLeft className="h-6 w-6" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1)
                    setRotation(0)
                    setViewer((prev) =>
                      prev
                        ? {
                            ...prev,
                            index: (prev.index + 1) % prev.photos.length,
                          }
                        : null
                    )
                  }}
                  className="absolute right-4 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/12 text-white transition hover:bg-white/25"
                  title="下一张 (→)"
                >
                  <ChevronRight className="h-6 w-6" />
                </button>
              </>
            ) : null}

            <img
              src={activeViewerPhoto.url}
              alt={activeViewerPhoto.name}
              style={{
                transform: `scale(${zoom}) rotate(${rotation}deg)`,
              }}
              className="max-h-full max-w-full select-none object-contain transition-transform duration-150"
            />
          </div>

          {/* 底部控制条 */}
          <div className="flex items-center justify-center pb-5 pt-2">
            <div className="flex items-center gap-1 rounded-full border border-white/15 bg-black/60 px-3 py-1.5 text-white shadow-lg">
              <button
                type="button"
                title="缩小"
                onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.2).toFixed(2)))}
                className="flex h-8 w-8 items-center justify-center rounded-full transition hover:bg-white/15"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="放大"
                onClick={() => setZoom((z) => Math.min(3, +(z + 0.2).toFixed(2)))}
                className="flex h-8 w-8 items-center justify-center rounded-full transition hover:bg-white/15"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="逆时针旋转"
                onClick={() => setRotation((r) => r - 90)}
                className="flex h-8 w-8 items-center justify-center rounded-full transition hover:bg-white/15"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="顺时针旋转"
                onClick={() => setRotation((r) => r + 90)}
                className="flex h-8 w-8 items-center justify-center rounded-full transition hover:bg-white/15"
              >
                <RotateCw className="h-4 w-4" />
              </button>
              <span className="mx-1 h-4 w-px bg-white/20" />
              <button
                type="button"
                title="在文件夹中显示"
                onClick={() => handleShowInFolder(activeViewerPhoto)}
                className="flex h-8 w-8 items-center justify-center rounded-full transition hover:bg-white/15"
              >
                <FolderOpen className="h-4 w-4" />
              </button>
              {viewer.fromTrash ? (
                <>
                  <button
                    type="button"
                    title="恢复到相册"
                    onClick={() =>
                      void handleRestoreFromRecycle(activeViewerPhoto)
                    }
                    className="flex h-8 w-8 items-center justify-center rounded-full text-emerald-400 transition hover:bg-white/15"
                  >
                    <Undo2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    title="移入系统回收站"
                    onClick={() => {
                      const target = activeViewerPhoto
                      setViewer(null)
                      setTrashConfirmTarget({
                        mode: "single",
                        photo: target,
                      })
                    }}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-rose-400 transition hover:bg-white/15"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  title="加入待删除"
                  onClick={() => void handleMoveToRecycle(activeViewerPhoto)}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-rose-400 transition hover:bg-white/15"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
