import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronUp,
  CopyPlus,
  Download,
  Edit3,
  GitMerge,
  Info,
  Plus,
  Save,
  Scissors,
  Trash2,
  Upload,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"

import { Badge } from "renderer/components/ui/badge"
import { Button } from "renderer/components/ui/button"
import { Checkbox } from "renderer/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "renderer/components/ui/dialog"
import { Input } from "renderer/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "renderer/components/ui/select"
import { Spinner } from "renderer/components/ui/spinner"
import type { IpcRpcClient } from "renderer/lib/ipc-rpc"

import { GameMap } from "./game-map"
import {
  ACTION_OPTIONS,
  GAME_KEY_ACTION,
  MACHINE_ACTION,
  MACHINE_MODE_OPTIONS,
  MAP_NAME_TO_WORLD_KEY,
  MOVE_MODE_OPTIONS,
  POINT_TYPE_OPTIONS,
  ROUTE_TYPE_OPTIONS,
  captureLoopPointRefs,
  computeRouteCenter,
  convertLegacyCoordinates,
  getActionParamsText,
  getActionText,
  getLoopModeLabel,
  getLoopValidationError,
  getMoveModeText,
  getPointTypeText,
  getRouteVersion,
  isValidMachineMode,
  normalizeLoadedRoute,
  normalizeLoopSegment,
  reindexPointsAndLoops,
  validateRouteData,
} from "./path-logic"
import {
  DEFAULT_GAME_KEY_OPTIONS,
  type GameKeyOption,
  type LoadedScriptResult,
  type PathInfo,
  type PathLoopSegment,
  type PathPoint,
  type PathRecord,
  type ScriptSaveResult,
  appendCopySuffix,
  downloadJsonFile,
  extractErrorMessage,
  fetchEditorGameKeys,
  getCurrentTimeString,
  isSubscribedOrDefaultScriptName,
  isValidGameKey,
  openExternalTutorialUrl,
} from "./shared"

const EMPTY_ACTION_SENTINEL = "__NONE__"
const PATH_EDITOR_TUTORIAL_URL = "https://docs.qq.com/doc/DRWF3anNXYVdNQVJr"

type MergeRouteItem = {
  name: string
  type?: string
  target?: string
  region?: string
  map?: string
}

type PathEditorProps = {
  rpcClient: IpcRpcClient
  initialData?: PathRecord | null
  originalName?: string | null
  isSubscribedOrDefault?: boolean
  onBack: () => void
  onSaved?: (savedName: string) => void
}

type PointFormState = {
  point_type: string
  move_mode: string
  action: string
  action_params: string
}

export function PathEditor({
  rpcClient,
  initialData = null,
  originalName = null,
  isSubscribedOrDefault = false,
  onBack,
  onSaved,
}: PathEditorProps) {
  const initialNormalized = useMemo(
    () => (initialData ? normalizeLoadedRoute(initialData) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

  const [routeInfo, setRouteInfo] = useState<PathInfo | null>(
    initialNormalized?.record.info ?? null
  )
  const [points, setPoints] = useState<PathPoint[]>(
    initialNormalized?.record.points ?? []
  )
  const [loops, setLoops] = useState<PathLoopSegment[]>(
    initialNormalized?.record.loops ?? []
  )
  const [currentWorld, setCurrentWorld] = useState<string>(() => {
    const mapKey = initialNormalized?.record.info.map
    return (mapKey && MAP_NAME_TO_WORLD_KEY[mapKey]) || "w01_v13"
  })
  const [mapCenter, setMapCenter] = useState<{ x: number; y: number }>(() =>
    computeRouteCenter(initialNormalized?.record.points ?? [])
  )
  const [viewResetToken, setViewResetToken] = useState(0)

  const [selectedPointIndex, setSelectedPointIndex] = useState(-1)
  const [routeOverviewCollapsed, setRouteOverviewCollapsed] = useState(false)
  const [loopsCollapsed, setLoopsCollapsed] = useState(false)

  const [currentOriginalName, setCurrentOriginalName] = useState<string | null>(
    originalName
  )
  const [readOnlyOrigin, setReadOnlyOrigin] = useState<boolean>(
    isSubscribedOrDefault
  )
  const [isDirty, setIsDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [gameKeyOptions, setGameKeyOptions] = useState<GameKeyOption[]>(
    DEFAULT_GAME_KEY_OPTIONS
  )

  // 点位编辑弹窗
  const [editPointIndex, setEditPointIndex] = useState<number>(-1)
  const [editPointForm, setEditPointForm] = useState<PointFormState>({
    point_type: "PASS",
    move_mode: "WALK",
    action: "",
    action_params: "",
  })

  // 点位添加模式 & 弹窗
  const [isAddingPoint, setIsAddingPoint] = useState(false)
  const [addingAfterIndex, setAddingAfterIndex] = useState(-1)
  const [addPointDialogOpen, setAddPointDialogOpen] = useState(false)
  const [newPointCoords, setNewPointCoords] = useState({ x: 0, y: 0 })
  const [newPointForm, setNewPointForm] = useState<PointFormState>({
    point_type: "PASS",
    move_mode: "WALK",
    action: "",
    action_params: "",
  })

  // 删除点位确认
  const [deletePointIndex, setDeletePointIndex] = useState<number | null>(null)

  // 路线信息编辑弹窗
  const [infoDialogOpen, setInfoDialogOpen] = useState(false)
  const [infoForm, setInfoForm] = useState({
    name: "",
    target: "无",
    type: "综合",
    count: "0",
    test_mode: false,
  })

  // 循环分段编辑弹窗
  const [loopDialogOpen, setLoopDialogOpen] = useState(false)
  const [editingLoopIndex, setEditingLoopIndex] = useState(-1)
  const [loopForm, setLoopForm] = useState<PathLoopSegment>({
    id: "",
    name: "",
    start_point_id: 0,
    end_point_id: 0,
    loop_count: 2,
  })

  // 拼接路线选择弹窗
  const [mergeDialogOpen, setMergeDialogOpen] = useState(false)
  const [mergeLoading, setMergeLoading] = useState(false)
  const [mergeSubmitting, setMergeSubmitting] = useState(false)
  const [mergeCandidates, setMergeCandidates] = useState<MergeRouteItem[]>([])
  const [mergeSearch, setMergeSearch] = useState("")
  const [mergeShowDefault, setMergeShowDefault] = useState(false)
  const [mergeSelectedName, setMergeSelectedName] = useState<string | null>(
    null
  )

  // 保存 / 返回弹窗
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false)
  const [saveAsOpen, setSaveAsOpen] = useState(false)
  const [saveAsName, setSaveAsName] = useState("")
  const [saveAsConflictHint, setSaveAsConflictHint] = useState("")
  const [overwriteConfirm, setOverwriteConfirm] = useState<{
    name: string
    payload: PathRecord
    origName: string | null
    isSubscribedOrDefault: boolean
  } | null>(null)

  const importInputRef = useRef<HTMLInputElement | null>(null)
  const rowRefs = useRef<Map<number, HTMLTableRowElement>>(new Map())

  useEffect(() => {
    void fetchEditorGameKeys(rpcClient).then(setGameKeyOptions)
  }, [rpcClient])

  const hasRoute = routeInfo !== null && points.length > 0
  const targetPointOptions = useMemo(
    () => points.filter((point) => point.point_type === "TARGET"),
    [points]
  )

  const getLoopPointLabel = (pointId: number): string => {
    const point = points.find((item) => item.id === pointId)
    return point
      ? `#${point.id} (${point.position[0].toFixed(0)}, ${point.position[1].toFixed(0)})`
      : `#${pointId}`
  }

  const normalizeActionChange = (
    form: PointFormState,
    nextAction: string
  ): PointFormState => {
    let nextParams = form.action_params
    if (nextAction === "RING_BELL") {
      nextParams = ""
    } else if (nextAction === MACHINE_ACTION) {
      if (!isValidMachineMode(nextParams)) nextParams = ""
    } else if (nextAction === GAME_KEY_ACTION) {
      if (!isValidGameKey(nextParams, gameKeyOptions)) nextParams = ""
    } else if (
      isValidMachineMode(nextParams) ||
      isValidGameKey(nextParams, gameKeyOptions)
    ) {
      nextParams = ""
    }
    return { ...form, action: nextAction, action_params: nextParams }
  }

  const validatePointActionParams = (
    action: string,
    actionParams: string
  ): boolean => {
    if (action === MACHINE_ACTION && !isValidMachineMode(actionParams)) {
      toast.error("请选择械控模式")
      return false
    }
    if (
      action === GAME_KEY_ACTION &&
      !isValidGameKey(actionParams, gameKeyOptions)
    ) {
      toast.error("请选择游戏按键")
      return false
    }
    return true
  }

  const handleImportFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result ?? "")) as PathRecord
        if (!validateRouteData(parsed, gameKeyOptions)) {
          toast.error("路径文件格式不正确")
          return
        }
        const { record, convertedLegacy } = normalizeLoadedRoute(parsed)
        setRouteInfo(record.info)
        setPoints(record.points)
        setLoops(record.loops ?? [])
        setSelectedPointIndex(-1)
        const worldKey =
          (record.info.map && MAP_NAME_TO_WORLD_KEY[record.info.map]) ||
          "w01_v13"
        setCurrentWorld(worldKey)
        setMapCenter(computeRouteCenter(record.points))
        setViewResetToken((n) => n + 1)
        setIsDirty(true)
        if (convertedLegacy) {
          toast.info("已自动将旧版本坐标转换为游戏坐标")
        }
        toast.success(`路径文件加载成功！共 ${record.points.length} 个路径点`)
      } catch {
        toast.error("文件解析失败，请检查文件格式")
      }
    }
    reader.readAsText(file)
  }

  const loadMergeCandidates = async (showDefaultFlag: boolean) => {
    setMergeLoading(true)
    try {
      const result = await rpcClient.sendRequest<unknown>("script.query_path", {
        show_default: showDefaultFlag,
      })
      const list = Array.isArray(result) ? result : []
      const items: MergeRouteItem[] = []
      for (const entry of list) {
        if (!entry || typeof entry !== "object") continue
        const rec = entry as Record<string, unknown>
        const info =
          rec.info && typeof rec.info === "object"
            ? (rec.info as Record<string, unknown>)
            : rec
        const name = typeof info.name === "string" ? info.name : ""
        if (!name) continue
        items.push({
          name,
          type: typeof info.type === "string" ? info.type : undefined,
          target: typeof info.target === "string" ? info.target : undefined,
          region: typeof info.region === "string" ? info.region : undefined,
          map: typeof info.map === "string" ? info.map : undefined,
        })
      }
      setMergeCandidates(items)
    } catch (error) {
      toast.error(extractErrorMessage(error, "加载路线列表失败"))
      setMergeCandidates([])
    } finally {
      setMergeLoading(false)
    }
  }

  const openMergeDialog = () => {
    if (!routeInfo) return
    if (loops.some((segment) => segment.loop_count === 0)) {
      toast.error("当前路线包含无限循环，不能在其后拼接路径")
      return
    }
    setMergeSearch("")
    setMergeSelectedName(null)
    setMergeDialogOpen(true)
    void loadMergeCandidates(mergeShowDefault)
  }

  const filteredMergeCandidates = useMemo(() => {
    const currentMap = routeInfo?.map
    const keyword = mergeSearch.trim().toLowerCase()
    return mergeCandidates.filter((item) => {
      if (currentMap && item.map && item.map !== currentMap) return false
      if (!keyword) return true
      return (
        item.name.toLowerCase().includes(keyword) ||
        (item.target?.toLowerCase().includes(keyword) ?? false) ||
        (item.region?.toLowerCase().includes(keyword) ?? false)
      )
    })
  }, [mergeCandidates, mergeSearch, routeInfo?.map])

  const mergeRouteData = (parsed: PathRecord): boolean => {
    if (!routeInfo) return false
    if (!validateRouteData(parsed, gameKeyOptions)) {
      toast.error("所选路线格式不正确，无法拼接")
      return false
    }
    if (
      routeInfo.map &&
      parsed.info?.map &&
      routeInfo.map !== parsed.info.map
    ) {
      toast.error("地图不一致，无法拼接！")
      return false
    }
    if (loops.some((segment) => segment.loop_count === 0)) {
      toast.error("当前路线包含无限循环，不能在其后拼接路径")
      return false
    }

    const isVersion2 = ["2.0", "2.1", "2.2"].includes(
      parsed.info?.version ?? ""
    )
    const mapName = parsed.info?.map
    const incomingPoints: PathPoint[] = (parsed.points ?? []).map((point) => {
      let x = point.position[0]
      let y = point.position[1]
      if (!isVersion2 && mapName) {
        const converted = convertLegacyCoordinates(x, y, mapName)
        x = converted.x
        y = converted.y
      }
      return { ...point, position: [x, y] }
    })

    const existingRefs = captureLoopPointRefs(points, loops)
    const incomingByOldId = new Map(
      incomingPoints.map((point) => [point.id, point])
    )
    const incomingRefs = (parsed.loops ?? []).map((segment) => ({
      segment,
      startPoint: incomingByOldId.get(segment.start_point_id),
      endPoint: incomingByOldId.get(segment.end_point_id),
    }))

    const mergedRaw = [...points, ...incomingPoints]
    const reindexed = reindexPointsAndLoops(mergedRaw, existingRefs)

    const oldToNew = new Map<PathPoint, PathPoint>()
    mergedRaw.forEach((oldPoint, index) => {
      oldToNew.set(oldPoint, reindexed.points[index])
    })
    const nextLoops = [...reindexed.loops]
    const usedIds = new Set(nextLoops.map((segment) => segment.id))

    incomingRefs.forEach((ref, idx) => {
      if (!ref.startPoint || !ref.endPoint) return
      const newStart = oldToNew.get(ref.startPoint)
      const newEnd = oldToNew.get(ref.endPoint)
      if (!newStart || !newEnd) return
      let id = ref.segment.id || `merged-${Date.now()}-${idx}`
      while (usedIds.has(id)) id = `${id}-merged`
      usedIds.add(id)
      nextLoops.push(
        normalizeLoopSegment({
          ...ref.segment,
          id,
          start_point_id: newStart.id,
          end_point_id: newEnd.id,
        })
      )
    })

    const loopError = getLoopValidationError(nextLoops, reindexed.points)
    if (loopError) {
      toast.error(`拼接后的循环无效：${loopError}`)
      return false
    }

    setPoints(reindexed.points)
    setLoops(nextLoops)
    setRouteInfo((prev) =>
      prev
        ? {
            ...prev,
            version: getRouteVersion(reindexed.points, nextLoops),
          }
        : prev
    )
    setIsDirty(true)
    toast.success(
      `路径拼接成功！新增 ${incomingPoints.length} 个路径点，当前共 ${reindexed.points.length} 个路径点`
    )
    return true
  }

  const handleConfirmMergeRoute = async () => {
    if (!mergeSelectedName) {
      toast.warning("请先选择要拼接的路线")
      return
    }
    setMergeSubmitting(true)
    try {
      const loaded = await rpcClient.sendRequest<
        LoadedScriptResult<PathRecord>
      >("script.get", {
        name: mergeSelectedName,
        category: "path",
      })
      if (mergeRouteData(loaded.data)) {
        setMergeDialogOpen(false)
      }
    } catch (error) {
      toast.error(extractErrorMessage(error, "读取待拼接路线失败"))
    } finally {
      setMergeSubmitting(false)
    }
  }

  const handleMapSelectPoint = (index: number) => {
    setSelectedPointIndex(index)
    const row = rowRefs.current.get(index)
    row?.scrollIntoView({ behavior: "smooth", block: "nearest" })
  }

  const openEditPoint = (index: number) => {
    const point = points[index]
    setEditPointIndex(index)
    setEditPointForm({
      point_type: point.point_type || "PASS",
      move_mode: point.move_mode || "WALK",
      action: point.action || "",
      action_params: point.action_params || "",
    })
  }

  const saveEditPoint = () => {
    if (editPointIndex < 0) return
    if (
      !validatePointActionParams(
        editPointForm.action,
        editPointForm.action_params
      )
    ) {
      return
    }
    const nextPoints = points.map((point, idx) =>
      idx === editPointIndex
        ? {
            ...point,
            point_type: editPointForm.point_type,
            move_mode: editPointForm.move_mode,
            action: editPointForm.action || undefined,
            action_params: editPointForm.action_params || undefined,
          }
        : point
    )
    const loopError = getLoopValidationError(loops, nextPoints)
    if (loopError) {
      toast.error(`修改会破坏循环分段：${loopError}`)
      return
    }
    setPoints(nextPoints)
    setRouteInfo((prev) =>
      prev ? { ...prev, version: getRouteVersion(nextPoints, loops) } : prev
    )
    setEditPointIndex(-1)
    setIsDirty(true)
    toast.success("路径点已更新")
  }

  const startAddPoint = (afterIndex: number) => {
    setAddingAfterIndex(afterIndex)
    setIsAddingPoint(true)
    toast.info("已进入点位添加模式，请在地图上点击选择新点位的坐标")
  }

  const handleMapAddPoint = (coords: { x: number; y: number }) => {
    if (!isAddingPoint) return
    setNewPointCoords({ x: coords.x, y: coords.y })
    setNewPointForm({
      point_type: "PASS",
      move_mode: "WALK",
      action: "",
      action_params: "",
    })
    setAddPointDialogOpen(true)
  }

  const confirmAddPoint = () => {
    if (
      !validatePointActionParams(
        newPointForm.action,
        newPointForm.action_params
      )
    ) {
      return
    }
    const x = Math.floor(newPointCoords.x * 100) / 100
    const y = Math.floor(newPointCoords.y * 100) / 100
    const newPoint: PathPoint = {
      id: 0,
      position: [x, y],
      point_type: newPointForm.point_type,
      move_mode: newPointForm.move_mode,
      action: newPointForm.action || undefined,
      action_params: newPointForm.action_params || undefined,
    }
    const loopRefs = captureLoopPointRefs(points, loops)
    const insertAt = addingAfterIndex + 1
    const rawNext = [...points]
    rawNext.splice(insertAt, 0, newPoint)
    const reindexed = reindexPointsAndLoops(rawNext, loopRefs)
    setPoints(reindexed.points)
    setLoops(reindexed.loops)
    setRouteInfo((prev) =>
      prev
        ? {
            ...prev,
            version: getRouteVersion(reindexed.points, reindexed.loops),
          }
        : prev
    )
    setIsAddingPoint(false)
    setAddingAfterIndex(-1)
    setAddPointDialogOpen(false)
    setSelectedPointIndex(insertAt)
    setIsDirty(true)
    toast.success("新点位已添加")
  }

  const cancelAddPoint = () => {
    setIsAddingPoint(false)
    setAddingAfterIndex(-1)
    setAddPointDialogOpen(false)
  }

  const confirmDeletePoint = () => {
    if (deletePointIndex === null) return
    const targetPoint = points[deletePointIndex]
    const loopRefs = captureLoopPointRefs(points, loops)
    const affectedCount = loopRefs.filter(
      (ref) => ref.startPoint === targetPoint || ref.endPoint === targetPoint
    ).length
    const rawNext = points.filter((_, idx) => idx !== deletePointIndex)
    const reindexed = reindexPointsAndLoops(rawNext, loopRefs)
    setPoints(reindexed.points)
    setLoops(reindexed.loops)
    setRouteInfo((prev) =>
      prev
        ? {
            ...prev,
            version: getRouteVersion(reindexed.points, reindexed.loops),
          }
        : prev
    )
    setSelectedPointIndex(-1)
    setDeletePointIndex(null)
    setIsDirty(true)
    toast.success(
      affectedCount > 0
        ? `点位已删除，同时移除 ${affectedCount} 个失效循环`
        : "点位已删除"
    )
  }

  const handleOptimizeRoute = () => {
    if (points.length === 0) {
      toast.warning("没有路径数据可优化")
      return
    }
    const originalCount = points.length
    const loopRefs = captureLoopPointRefs(points, loops)
    const kept = points.filter((point) => point.point_type === "TARGET")
    const reindexed = reindexPointsAndLoops(kept, loopRefs)
    const removedCount = originalCount - reindexed.points.length
    setPoints(reindexed.points)
    setLoops(reindexed.loops)
    setSelectedPointIndex(-1)
    setIsDirty(true)
    toast.success(`路径优化完成！删除了 ${removedCount} 个冗余途径点`)
  }

  const openEditRouteInfo = () => {
    if (!routeInfo) return
    setInfoForm({
      name: routeInfo.name || "",
      target: routeInfo.target || "无",
      type: routeInfo.type || "综合",
      count: String(routeInfo.count ?? 0),
      test_mode: Boolean(routeInfo.test_mode),
    })
    setInfoDialogOpen(true)
  }

  const saveRouteInfo = () => {
    if (!routeInfo) return
    const parsedCount = Number(infoForm.count)
    setRouteInfo({
      ...routeInfo,
      name: infoForm.name,
      target: infoForm.target,
      type: infoForm.type,
      count: Number.isNaN(parsedCount) ? 0 : Math.floor(parsedCount),
      test_mode: infoForm.test_mode,
    })
    setInfoDialogOpen(false)
    setIsDirty(true)
    toast.success("路径信息已更新")
  }

  const openAddLoop = () => {
    if (targetPointOptions.length < 2) {
      toast.warning("至少需要两个必经点才能创建循环")
      return
    }
    setEditingLoopIndex(-1)
    setLoopForm({
      id: `loop-${Date.now()}`,
      name: `循环${loops.length + 1}`,
      start_point_id: targetPointOptions[0].id,
      end_point_id: targetPointOptions[targetPointOptions.length - 1].id,
      loop_count: 2,
    })
    setLoopDialogOpen(true)
  }

  const openEditLoop = (index: number) => {
    setEditingLoopIndex(index)
    setLoopForm(normalizeLoopSegment(loops[index]))
    setLoopDialogOpen(true)
  }

  const saveLoop = () => {
    const normalized = normalizeLoopSegment(loopForm)
    const candidate = [...loops]
    if (editingLoopIndex >= 0) candidate[editingLoopIndex] = normalized
    else candidate.push(normalized)
    const error = getLoopValidationError(candidate, points)
    if (error) {
      toast.error(error)
      return
    }
    setLoops(candidate)
    setRouteInfo((prev) =>
      prev ? { ...prev, version: getRouteVersion(points, candidate) } : prev
    )
    setLoopDialogOpen(false)
    setIsDirty(true)
    toast.success(editingLoopIndex >= 0 ? "循环分段已更新" : "循环分段已添加")
  }

  const deleteLoop = (index: number) => {
    const nextLoops = loops.filter((_, idx) => idx !== index)
    setLoops(nextLoops)
    setRouteInfo((prev) =>
      prev ? { ...prev, version: getRouteVersion(points, nextLoops) } : prev
    )
    setIsDirty(true)
  }

  const buildPreparedPayload = (overrideName?: string): PathRecord | null => {
    if (!routeInfo || points.length === 0) {
      toast.warning("没有路径数据可保存或导出")
      return null
    }
    const firstPoint = points[0]
    const lastPoint = points[points.length - 1]
    if (firstPoint.point_type !== "TARGET") {
      toast.error("路径起点的类型必须是必经点")
      return null
    }
    if (firstPoint.action !== "TELEPORT") {
      toast.error('路径起点的动作必须是"传送"')
      return null
    }
    if (lastPoint.point_type !== "TARGET") {
      toast.error("路径终点的类型必须是必经点")
      return null
    }
    const name = (overrideName ?? routeInfo.name).trim()
    if (!name) {
      toast.error("必须要填写路线名称")
      return null
    }
    const loopError = getLoopValidationError(loops, points)
    if (loopError) {
      toast.error(loopError)
      return null
    }

    const version = getRouteVersion(points, loops)
    const nextInfo: PathInfo = {
      ...routeInfo,
      name,
      type: routeInfo.type || "综合",
      target: routeInfo.target || "无",
      count: routeInfo.count ?? 0,
      version,
      update_time: getCurrentTimeString(),
    }
    return {
      info: nextInfo,
      points: points.map((point) => ({
        id: point.id,
        position: point.position,
        point_type: point.point_type,
        move_mode: point.move_mode,
        action: point.action || undefined,
        action_params: point.action_params || undefined,
      })),
      loops: loops.map(normalizeLoopSegment),
    }
  }

  const handleExport = () => {
    const payload = buildPreparedPayload()
    if (!payload) return
    setRouteInfo(payload.info)
    downloadJsonFile(payload.info.name, payload)
    toast.success("路径文件已导出")
  }

  const executeSave = async (
    payload: PathRecord,
    origName: string | null,
    overwrite: boolean,
    keepReadOnlyOrigin = false
  ) => {
    setSaving(true)
    try {
      const result = await rpcClient.sendRequest<ScriptSaveResult<PathRecord>>(
        "script.save",
        {
          category: "path",
          data: payload,
          original_name: origName ?? undefined,
          overwrite,
        }
      )
      setRouteInfo(result.data?.info ?? payload.info)
      setCurrentOriginalName(result.name)
      setReadOnlyOrigin(keepReadOnlyOrigin)
      setIsDirty(false)
      setSaveAsOpen(false)
      setSaveAsConflictHint("")
      setOverwriteConfirm(null)
      toast.success(`路线已保存到本地：${result.name}`)
      onSaved?.(result.name)
    } catch (error) {
      const message = extractErrorMessage(error, "保存路线失败")
      const isProtectedErr =
        message.includes("是订阅脚本") || message.includes("是内置脚本")
      if (!overwrite && (message.includes("已存在同名") || isProtectedErr)) {
        setOverwriteConfirm({
          name: payload.info.name,
          payload,
          origName,
          isSubscribedOrDefault: isProtectedErr,
        })
      } else {
        toast.error(message)
      }
    } finally {
      setSaving(false)
    }
  }

  const openSaveAsDialog = async () => {
    const base = routeInfo?.name?.trim() ?? ""
    const conflict =
      (readOnlyOrigin && base === (currentOriginalName ?? "")) ||
      (await isSubscribedOrDefaultScriptName(base, rpcClient, "path"))
    if (conflict) {
      setSaveAsConflictHint(
        `路线名称「${base}」与订阅/内置脚本重复，请修改名称保存为新副本`
      )
      setSaveAsName(appendCopySuffix(base))
    } else {
      setSaveAsConflictHint("")
      setSaveAsName(base ? appendCopySuffix(base) : "")
    }
    setSaveAsOpen(true)
  }

  const handlePrimarySave = async () => {
    const payload = buildPreparedPayload()
    if (!payload) return
    const isProtected =
      (readOnlyOrigin && payload.info.name === (currentOriginalName ?? "")) ||
      (await isSubscribedOrDefaultScriptName(
        payload.info.name,
        rpcClient,
        "path"
      ))
    if (isProtected) {
      setOverwriteConfirm({
        name: payload.info.name,
        payload,
        origName: currentOriginalName,
        isSubscribedOrDefault: true,
      })
      return
    }
    void executeSave(payload, currentOriginalName, false, false)
  }

  const handleConfirmSaveAs = async () => {
    const trimmed = saveAsName.trim()
    if (!trimmed) {
      toast.warning("请输入新的路线名称")
      return
    }
    const conflict = await isSubscribedOrDefaultScriptName(
      trimmed,
      rpcClient,
      "path"
    )
    if (conflict) {
      setSaveAsConflictHint(
        `路线名称「${trimmed}」与订阅/内置脚本重复，请修改名称保存为新副本`
      )
      setSaveAsName(appendCopySuffix(trimmed))
      return
    }
    const payload = buildPreparedPayload(trimmed)
    if (!payload) return
    void executeSave(payload, null, false, false)
  }

  const handleRequestBack = () => {
    if (isDirty) {
      setLeaveConfirmOpen(true)
      return
    }
    onBack()
  }

  const renderPointFormFields = (
    form: PointFormState,
    setForm: React.Dispatch<React.SetStateAction<PointFormState>>
  ) => (
    <div className="flex flex-col gap-3 py-2">
      <div className="grid grid-cols-[84px_1fr] items-center gap-3 text-sm">
        <span className="text-right text-slate-600 dark:text-slate-300">
          点类型
        </span>
        <Select
          value={form.point_type}
          onValueChange={(value) => setForm({ ...form, point_type: value })}
        >
          <SelectTrigger size="sm" className="w-full bg-white dark:bg-slate-900">
            <SelectValue placeholder="请选择点类型" />
          </SelectTrigger>
          <SelectContent>
            {POINT_TYPE_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-[84px_1fr] items-center gap-3 text-sm">
        <span className="text-right text-slate-600 dark:text-slate-300">
          移动模式
        </span>
        <Select
          value={form.move_mode}
          onValueChange={(value) => setForm({ ...form, move_mode: value })}
        >
          <SelectTrigger size="sm" className="w-full bg-white dark:bg-slate-900">
            <SelectValue placeholder="请选择移动模式" />
          </SelectTrigger>
          <SelectContent>
            {MOVE_MODE_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-[84px_1fr] items-center gap-3 text-sm">
        <span className="text-right text-slate-600 dark:text-slate-300">
          动作
        </span>
        <Select
          value={form.action || EMPTY_ACTION_SENTINEL}
          onValueChange={(value) => {
            const actual = value === EMPTY_ACTION_SENTINEL ? "" : value
            setForm((prev) => normalizeActionChange(prev, actual))
          }}
        >
          <SelectTrigger size="sm" className="w-full bg-white dark:bg-slate-900">
            <SelectValue placeholder="请选择动作" />
          </SelectTrigger>
          <SelectContent>
            {ACTION_OPTIONS.map((opt) => (
              <SelectItem
                key={opt.value || EMPTY_ACTION_SENTINEL}
                value={opt.value || EMPTY_ACTION_SENTINEL}
              >
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {form.action === MACHINE_ACTION ? (
        <div className="grid grid-cols-[84px_1fr] items-center gap-3 text-sm">
          <span className="text-right text-slate-600 dark:text-slate-300">
            械控模式 *
          </span>
          <Select
            value={form.action_params}
            onValueChange={(value) =>
              setForm({ ...form, action_params: value })
            }
          >
            <SelectTrigger
              size="sm"
              className="w-full bg-white dark:bg-slate-900"
            >
              <SelectValue placeholder="请选择械控模式" />
            </SelectTrigger>
            <SelectContent>
              {MACHINE_MODE_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : form.action === GAME_KEY_ACTION ? (
        <div className="grid grid-cols-[84px_1fr] items-center gap-3 text-sm">
          <span className="text-right text-slate-600 dark:text-slate-300">
            游戏按键 *
          </span>
          <Select
            value={form.action_params}
            onValueChange={(value) =>
              setForm({ ...form, action_params: value })
            }
          >
            <SelectTrigger
              size="sm"
              className="w-full bg-white dark:bg-slate-900"
            >
              <SelectValue placeholder="请选择游戏按键" />
            </SelectTrigger>
            <SelectContent>
              {gameKeyOptions.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : form.action !== "RING_BELL" ? (
        <div className="grid grid-cols-[84px_1fr] items-center gap-3 text-sm">
          <span className="text-right text-slate-600 dark:text-slate-300">
            动作参数
          </span>
          <Input
            value={form.action_params}
            placeholder="请输入动作参数（如等待秒数、宏名、按键名等）"
            onChange={(event) =>
              setForm({ ...form, action_params: event.target.value })
            }
            className="h-8 text-sm"
          />
        </div>
      ) : null}
    </div>
  )

  const loopModePreview = getLoopModeLabel(loopForm, points)
  const loopModeInvalid = loopModePreview.includes("不能")

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <input
        ref={importInputRef}
        type="file"
        accept=".json"
        onChange={handleImportFile}
        className="hidden"
      />

      {/* 顶部工具栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-pink-100/80 bg-white/95 px-4 py-2.5 shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleRequestBack}
            className="text-slate-600 hover:bg-pink-50 hover:text-pink-600 dark:text-slate-300 dark:hover:bg-pink-500/15"
          >
            <ArrowLeft className="h-4 w-4" />
            返回列表
          </Button>
          <span className="h-4 w-px bg-slate-200 dark:bg-slate-700" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            路线编辑器
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              void openExternalTutorialUrl(PATH_EDITOR_TUTORIAL_URL).then(
                (ok) => {
                  if (!ok) {
                    toast.error("无法打开链接，请检查 Windows 默认浏览器设置")
                  }
                }
              )
            }}
            className="h-7 px-2 text-xs text-pink-600 hover:bg-pink-50 hover:text-pink-700 dark:text-pink-300 dark:hover:bg-pink-500/15"
          >
            <BookOpen className="h-3.5 w-3.5" />
            使用教程
          </Button>
          {routeInfo ? (
            <Badge variant="outline" className="text-xs font-normal">
              v{routeInfo.version || "2.0"}
            </Badge>
          ) : null}
          {isDirty ? (
            <Badge className="border-pink-200 bg-pink-50 text-pink-600 dark:border-pink-700/60 dark:bg-pink-500/15 dark:text-pink-300">
              未保存
            </Badge>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => importInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" />
            导入JSON
          </Button>
          {hasRoute ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExport}
              >
                <Download className="h-3.5 w-3.5" />
                导出JSON
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={openMergeDialog}
              >
                <GitMerge className="h-3.5 w-3.5" />
                拼接路径
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleOptimizeRoute}
                className="text-amber-600 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-500/15"
              >
                <Scissors className="h-3.5 w-3.5" />
                删除途径点
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={() => void openSaveAsDialog()}
              >
                <CopyPlus className="h-3.5 w-3.5" />
                另存为
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={saving}
                onClick={() => void handlePrimarySave()}
                className="bg-pink-500 text-white hover:bg-pink-600"
              >
                <Save className="h-3.5 w-3.5" />
                保存
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {/* 左右分栏 */}
      <div className="flex min-h-0 flex-1 gap-3">
        {/* 左侧地图区 */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-pink-100/80 bg-white/95 p-3 shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                游戏地图
              </h3>
              {routeInfo?.region ? (
                <Badge variant="outline" className="text-xs font-normal">
                  {routeInfo.region}
                </Badge>
              ) : null}
              {routeInfo?.type ? (
                <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-700/60 dark:bg-emerald-500/15 dark:text-emerald-300">
                  {routeInfo.type}
                </Badge>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full border-2 border-red-500 bg-black" />
                必经点
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-[#00FF00]" />
                含动作
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-black" />
                步行
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full border border-slate-400 bg-white" />
                跳跃
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full border border-slate-700 bg-yellow-300" />
                已选中
              </span>
            </div>
          </div>

          <div className="relative isolate z-0 min-h-0 flex-1">
            {isAddingPoint ? (
              <div className="pointer-events-auto absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-pink-300 bg-white/95 px-4 py-1.5 text-xs font-medium text-pink-600 shadow-md dark:border-pink-600 dark:bg-slate-900/95 dark:text-pink-300">
                <Plus className="h-3.5 w-3.5" />
                <span>点击地图选择新点位坐标</span>
                <button
                  type="button"
                  onClick={cancelAddPoint}
                  className="ml-1 rounded-full bg-rose-50 px-2 py-0.5 text-rose-600 hover:bg-rose-100 dark:bg-rose-500/20 dark:text-rose-300"
                >
                  取消
                </button>
              </div>
            ) : null}

            <GameMap
              worldKey={currentWorld}
              centerPosition={mapCenter}
              viewResetToken={viewResetToken}
              routePoints={points}
              selectedPointIndex={selectedPointIndex}
              editMode={isAddingPoint}
              onAddPoint={handleMapAddPoint}
              onSelectPoint={handleMapSelectPoint}
            />
          </div>
        </div>

        {/* 右侧路线详情 + 循环分段 + 点位表格 */}
        <div className="flex w-[470px] shrink-0 flex-col gap-3 min-h-0 xl:w-[530px]">
          {!hasRoute ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-pink-100/80 bg-white/95 p-6 text-center shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                请导入路线 JSON 文件开始编辑，或从路线列表中选择一条路线进入
              </p>
              <Button
                type="button"
                size="sm"
                onClick={() => importInputRef.current?.click()}
                className="bg-pink-500 text-white hover:bg-pink-600"
              >
                <Upload className="h-4 w-4" />
                导入路线文件
              </Button>
            </div>
          ) : (
            <>
              {/* 路线概览 */}
              <div className="shrink-0 rounded-2xl border border-pink-100/80 bg-white/95 shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                  <span className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {routeInfo.name || "未命名路线"}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={openEditRouteInfo}
                      className="h-7 px-2 text-xs text-pink-600 hover:bg-pink-50 dark:text-pink-300 dark:hover:bg-pink-500/15"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      编辑路径信息
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      onClick={() =>
                        setRouteOverviewCollapsed((prev) => !prev)
                      }
                      className="h-7 w-7 text-slate-500"
                    >
                      {routeOverviewCollapsed ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronUp className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </div>
                {!routeOverviewCollapsed ? (
                  <div className="grid grid-cols-3 gap-2 border-t border-slate-100 px-3.5 py-2.5 text-xs dark:border-slate-800">
                    <div>
                      <span className="text-slate-400">目标：</span>
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        {routeInfo.target || "无"}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400">类型：</span>
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        {routeInfo.type || "综合"}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400">数量：</span>
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        {routeInfo.count ?? 0}
                      </span>
                    </div>
                    {routeInfo.test_mode ? (
                      <div className="col-span-3 text-amber-600 dark:text-amber-300">
                        测试模式已开启（跑图时跳过采集/捕虫/清洁/钓鱼）
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {/* 循环分段 */}
              <div className="shrink-0 rounded-2xl border border-pink-100/80 bg-white/95 shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
                <div className="flex items-center justify-between gap-2 px-3.5 py-2">
                  <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    循环分段（{loops.length}）
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={openAddLoop}
                      className="h-7 px-2 text-xs"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      添加循环
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => setLoopsCollapsed((prev) => !prev)}
                      className="h-7 w-7 text-slate-500"
                    >
                      {loopsCollapsed ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronUp className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </div>
                {!loopsCollapsed ? (
                  <div className="max-h-36 overflow-y-auto border-t border-slate-100 px-3.5 py-2 dark:border-slate-800">
                    {loops.length === 0 ? (
                      <p className="py-1 text-xs text-slate-400">
                        未配置循环，路线将只执行一次
                      </p>
                    ) : (
                      <div className="flex flex-col gap-1.5">
                        {loops.map((segment, index) => (
                          <div
                            key={segment.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-800/60"
                          >
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-slate-800 dark:text-slate-100">
                                {segment.name || segment.id}
                              </div>
                              <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                                {getLoopPointLabel(segment.start_point_id)} →{" "}
                                {getLoopPointLabel(segment.end_point_id)} ·{" "}
                                {segment.loop_count === 0
                                  ? "无限循环"
                                  : `共${segment.loop_count}轮`}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <Button
                                type="button"
                                size="icon-sm"
                                variant="ghost"
                                onClick={() => openEditLoop(index)}
                                className="h-6 w-6"
                              >
                                <Edit3 className="h-3 w-3" />
                              </Button>
                              <Button
                                type="button"
                                size="icon-sm"
                                variant="ghost"
                                onClick={() => deleteLoop(index)}
                                className="h-6 w-6 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/15"
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>

              {/* 路径点列表 */}
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-pink-100/80 bg-white/95 shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
                <div className="shrink-0 border-b border-slate-100 px-3.5 py-2.5 text-sm font-semibold text-slate-800 dark:border-slate-800 dark:text-slate-100">
                  路径点列表（{points.length}）
                </div>
                <div className="min-h-0 flex-1 overflow-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 dark:bg-slate-800 dark:text-slate-300">
                      <tr className="border-b border-slate-200 dark:border-slate-700">
                        <th className="px-2 py-2 text-center font-medium">ID</th>
                        <th className="px-2 py-2 text-center font-medium">
                          坐标
                        </th>
                        <th className="px-1.5 py-2 text-center font-medium">
                          类型
                        </th>
                        <th className="px-1.5 py-2 text-center font-medium">
                          移动
                        </th>
                        <th className="px-1.5 py-2 text-center font-medium">
                          动作
                        </th>
                        <th className="px-1.5 py-2 text-center font-medium">
                          参数
                        </th>
                        <th className="px-2 py-2 text-center font-medium">
                          操作
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {points.map((point, index) => {
                        const selected = selectedPointIndex === index
                        return (
                          <tr
                            key={`${point.id}-${index}`}
                            ref={(el) => {
                              if (el) rowRefs.current.set(index, el)
                              else rowRefs.current.delete(index)
                            }}
                            onClick={() => setSelectedPointIndex(index)}
                            className={`cursor-pointer border-b border-slate-100 transition dark:border-slate-800/80 ${
                              selected
                                ? "bg-pink-50/90 dark:bg-pink-500/20"
                                : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                            }`}
                          >
                            <td className="px-2 py-1.5 text-center font-mono text-slate-600 dark:text-slate-300">
                              {point.id}
                            </td>
                            <td className="whitespace-nowrap px-2 py-1.5 text-center font-mono text-[11px] text-slate-700 dark:text-slate-300">
                              {point.position[0].toFixed(0)},{" "}
                              {point.position[1].toFixed(0)}
                            </td>
                            <td className="px-1.5 py-1.5 text-center">
                              <span
                                className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${
                                  point.point_type === "TARGET"
                                    ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                                    : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                                }`}
                              >
                                {getPointTypeText(point.point_type)}
                              </span>
                            </td>
                            <td className="px-1.5 py-1.5 text-center text-slate-700 dark:text-slate-300">
                              {getMoveModeText(point.move_mode)}
                            </td>
                            <td className="px-1.5 py-1.5 text-center">
                              {point.action ? (
                                <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                                  {getActionText(point.action)}
                                </span>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                            <td
                              className="max-w-[78px] truncate px-1.5 py-1.5 text-center text-slate-600 dark:text-slate-300"
                              title={getActionParamsText(point, gameKeyOptions)}
                            >
                              {getActionParamsText(point, gameKeyOptions)}
                            </td>
                            <td className="px-1.5 py-1.5 text-center">
                              <div className="inline-flex items-center gap-0.5">
                                <button
                                  type="button"
                                  title="在此行后添加点位"
                                  disabled={isAddingPoint}
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    startAddPoint(index)
                                  }}
                                  className="flex h-6 w-6 items-center justify-center rounded-md text-emerald-600 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-400 dark:hover:bg-emerald-500/15"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="编辑此点位"
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    openEditPoint(index)
                                  }}
                                  className="flex h-6 w-6 items-center justify-center rounded-md text-sky-600 hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-sky-500/15"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="删除此点位"
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    setDeletePointIndex(index)
                                  }}
                                  className="flex h-6 w-6 items-center justify-center rounded-md text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/15"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* 编辑路径点弹窗 */}
      <Dialog
        open={editPointIndex >= 0}
        onOpenChange={(open) => {
          if (!open) setEditPointIndex(-1)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              编辑路径点 {editPointIndex >= 0 ? `#${points[editPointIndex]?.id}` : ""}
            </DialogTitle>
          </DialogHeader>
          {renderPointFormFields(editPointForm, setEditPointForm)}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditPointIndex(-1)}
            >
              取消
            </Button>
            <Button
              type="button"
              onClick={saveEditPoint}
              className="bg-pink-500 text-white hover:bg-pink-600"
            >
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 添加新点位弹窗 */}
      <Dialog
        open={addPointDialogOpen}
        onOpenChange={(open) => {
          if (!open) cancelAddPoint()
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>添加新点位</DialogTitle>
          </DialogHeader>
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            <strong>坐标：</strong>({newPointCoords.x.toFixed(0)},{" "}
            {newPointCoords.y.toFixed(0)})
          </div>
          {renderPointFormFields(newPointForm, setNewPointForm)}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={cancelAddPoint}>
              取消
            </Button>
            <Button
              type="button"
              onClick={confirmAddPoint}
              className="bg-pink-500 text-white hover:bg-pink-600"
            >
              添加
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 编辑路线信息弹窗 */}
      <Dialog open={infoDialogOpen} onOpenChange={setInfoDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>编辑路径信息</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-2 text-sm">
            <div className="grid grid-cols-[84px_1fr] items-center gap-3">
              <span className="text-right text-slate-600 dark:text-slate-300">
                路径名称
              </span>
              <Input
                value={infoForm.name}
                placeholder="请输入路径名称"
                onChange={(event) =>
                  setInfoForm({ ...infoForm, name: event.target.value })
                }
                className="h-8"
              />
            </div>
            <div className="grid grid-cols-[84px_1fr] items-center gap-3">
              <span className="text-right text-slate-600 dark:text-slate-300">
                素材名
              </span>
              <Input
                value={infoForm.target}
                placeholder="请输入素材名"
                onChange={(event) =>
                  setInfoForm({ ...infoForm, target: event.target.value })
                }
                className="h-8"
              />
            </div>
            <div className="grid grid-cols-[84px_1fr] items-center gap-3">
              <span className="text-right text-slate-600 dark:text-slate-300">
                行为类型
              </span>
              <Select
                value={infoForm.type}
                onValueChange={(value) =>
                  setInfoForm({ ...infoForm, type: value })
                }
              >
                <SelectTrigger
                  size="sm"
                  className="w-full bg-white dark:bg-slate-900"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROUTE_TYPE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-[84px_1fr] items-center gap-3">
              <span className="text-right text-slate-600 dark:text-slate-300">
                材料数量
              </span>
              <Input
                type="number"
                value={infoForm.count}
                onChange={(event) =>
                  setInfoForm({ ...infoForm, count: event.target.value })
                }
                className="h-8"
              />
            </div>
            <div className="grid grid-cols-[84px_1fr] items-start gap-3 pt-1">
              <span className="pt-0.5 text-right text-slate-600 dark:text-slate-300">
                测试模式
              </span>
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="route-test-mode-checkbox"
                    checked={infoForm.test_mode}
                    onCheckedChange={(checked) =>
                      setInfoForm({
                        ...infoForm,
                        test_mode: checked === true,
                      })
                    }
                  />
                  <label
                    htmlFor="route-test-mode-checkbox"
                    className="cursor-pointer text-xs text-slate-700 dark:text-slate-200"
                  >
                    开启测试模式
                  </label>
                </div>
                <span className="text-[11px] text-slate-400">
                  开启后跑图过程中不会执行采集、捕虫、清洁、钓鱼，可用于快速测试路线是否流畅。
                </span>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setInfoDialogOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              onClick={saveRouteInfo}
              className="bg-pink-500 text-white hover:bg-pink-600"
            >
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 添加/编辑循环分段弹窗 */}
      <Dialog open={loopDialogOpen} onOpenChange={setLoopDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingLoopIndex >= 0 ? "编辑循环分段" : "添加循环分段"}
            </DialogTitle>
          </DialogHeader>
          <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50/80 p-3 text-xs text-sky-800 dark:border-sky-800/60 dark:bg-sky-500/10 dark:text-sky-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <div className="font-semibold">支持两种循环方式</div>
              <p className="mt-0.5">
                方式一：循环起点是传送点，跑到循环终点后自动传送回起点。
              </p>
              <p>方式二：循环起点和终点足够接近，跑完一遍后能够走回起点。</p>
            </div>
          </div>

          <div className="flex flex-col gap-3 py-1 text-sm">
            <div className="grid grid-cols-[90px_1fr] items-center gap-3">
              <span className="text-right text-slate-600 dark:text-slate-300">
                名称
              </span>
              <Input
                value={loopForm.name ?? ""}
                maxLength={30}
                onChange={(event) =>
                  setLoopForm({ ...loopForm, name: event.target.value })
                }
                className="h-8"
              />
            </div>
            <div className="grid grid-cols-[90px_1fr] items-center gap-3">
              <span className="text-right text-slate-600 dark:text-slate-300">
                循环起点
              </span>
              <Select
                value={String(loopForm.start_point_id)}
                onValueChange={(value) =>
                  setLoopForm({ ...loopForm, start_point_id: Number(value) })
                }
              >
                <SelectTrigger
                  size="sm"
                  className="w-full bg-white dark:bg-slate-900"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {targetPointOptions.map((point) => (
                    <SelectItem key={point.id} value={String(point.id)}>
                      {getLoopPointLabel(point.id)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-[90px_1fr] items-center gap-3">
              <span className="text-right text-slate-600 dark:text-slate-300">
                循环终点
              </span>
              <Select
                value={String(loopForm.end_point_id)}
                onValueChange={(value) =>
                  setLoopForm({ ...loopForm, end_point_id: Number(value) })
                }
              >
                <SelectTrigger
                  size="sm"
                  className="w-full bg-white dark:bg-slate-900"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {targetPointOptions.map((point) => (
                    <SelectItem key={point.id} value={String(point.id)}>
                      {getLoopPointLabel(point.id)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-[90px_1fr] items-center gap-3">
              <span className="text-right text-slate-600 dark:text-slate-300">
                循环轮数
              </span>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={loopForm.loop_count}
                  onChange={(event) =>
                    setLoopForm({
                      ...loopForm,
                      loop_count: Math.max(
                        0,
                        Math.floor(Number(event.target.value) || 0)
                      ),
                    })
                  }
                  className="h-8 w-28"
                />
                <span className="text-xs text-slate-400">
                  0 表示无限循环
                </span>
              </div>
            </div>
            <div className="grid grid-cols-[90px_1fr] items-center gap-3">
              <span className="text-right text-slate-600 dark:text-slate-300">
                循环方式
              </span>
              <div>
                <Badge
                  className={
                    loopModeInvalid
                      ? "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-700/60 dark:bg-rose-500/15 dark:text-rose-300"
                      : "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-700/60 dark:bg-emerald-500/15 dark:text-emerald-300"
                  }
                >
                  {loopModePreview}
                </Badge>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setLoopDialogOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              onClick={saveLoop}
              className="bg-pink-500 text-white hover:bg-pink-600"
            >
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除点位确认 */}
      <Dialog
        open={deletePointIndex !== null}
        onOpenChange={(open) => {
          if (!open) setDeletePointIndex(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>确认删除点位</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            确定要删除点位 #
            {deletePointIndex !== null ? points[deletePointIndex]?.id : ""} 吗？
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeletePointIndex(null)}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={confirmDeletePoint}
            >
              删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 另存为弹窗 */}
      <Dialog
        open={saveAsOpen}
        onOpenChange={(open) => {
          setSaveAsOpen(open)
          if (!open) setSaveAsConflictHint("")
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>路线另存为</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-2 py-2">
            {saveAsConflictHint ? (
              <p className="text-xs text-amber-600 dark:text-amber-300">
                {saveAsConflictHint}
              </p>
            ) : null}
            <Input
              value={saveAsName}
              placeholder="请输入新的路线名称"
              onChange={(event) => {
                setSaveAsName(event.target.value)
                if (saveAsConflictHint) setSaveAsConflictHint("")
              }}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setSaveAsOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={saving}
              onClick={() => void handleConfirmSaveAs()}
              className="bg-pink-500 text-white hover:bg-pink-600"
            >
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 覆盖保存确认（订阅/内置脚本或同名本地脚本） */}
      <Dialog
        open={overwriteConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setOverwriteConfirm(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {overwriteConfirm?.isSubscribedOrDefault
                ? "覆盖保存确认"
                : "存在同名路线"}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {overwriteConfirm?.isSubscribedOrDefault
              ? `「${overwriteConfirm.name}」为订阅或内置脚本，是否确定覆盖保存？如需保留原脚本，请取消并使用「另存为」。`
              : `本地已存在名为「${overwriteConfirm?.name}」的路线，是否覆盖保存？`}
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOverwriteConfirm(null)}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={saving}
              onClick={() => {
                if (!overwriteConfirm) return
                void executeSave(
                  overwriteConfirm.payload,
                  overwriteConfirm.origName,
                  true,
                  overwriteConfirm.isSubscribedOrDefault
                )
              }}
            >
              覆盖保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 从路线列表拼接路径弹窗 */}
      <Dialog open={mergeDialogOpen} onOpenChange={setMergeDialogOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>从路线列表选择拼接路径</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-1">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={mergeSearch}
                placeholder="按路线名、素材名或区域筛选..."
                onChange={(event) => setMergeSearch(event.target.value)}
                className="h-8 flex-1 text-sm"
              />
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <Checkbox
                  id="merge-show-default-checkbox"
                  checked={mergeShowDefault}
                  onCheckedChange={(checked) => {
                    const next = checked === true
                    setMergeShowDefault(next)
                    void loadMergeCandidates(next)
                  }}
                />
                <label
                  htmlFor="merge-show-default-checkbox"
                  className="cursor-pointer select-none"
                >
                  显示一条龙路线
                </label>
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700">
              {mergeLoading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-400">
                  <Spinner className="size-4" />
                  正在加载路线列表...
                </div>
              ) : filteredMergeCandidates.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  没有找到可拼接的同地图路线
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredMergeCandidates.map((item) => {
                    const selected = mergeSelectedName === item.name
                    return (
                      <button
                        key={item.name}
                        type="button"
                        onClick={() => setMergeSelectedName(item.name)}
                        className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition ${
                          selected
                            ? "bg-pink-50 text-pink-700 dark:bg-pink-500/20 dark:text-pink-200"
                            : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-slate-800 dark:text-slate-100">
                            {item.name}
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-slate-400">
                            {[item.type, item.target, item.region]
                              .filter(Boolean)
                              .join(" · ") || "无附加信息"}
                          </div>
                        </div>
                        {selected ? (
                          <Badge className="shrink-0 bg-pink-500 text-white">
                            已选
                          </Badge>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setMergeDialogOpen(false)}
              disabled={mergeSubmitting}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={!mergeSelectedName || mergeSubmitting}
              onClick={() => void handleConfirmMergeRoute()}
              className="bg-pink-500 text-white hover:bg-pink-600"
            >
              {mergeSubmitting ? "拼接中..." : "确认拼接"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 未保存返回确认 */}
      <Dialog open={leaveConfirmOpen} onOpenChange={setLeaveConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>放弃未保存的修改？</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            当前路线还有未保存的修改，返回列表后这些修改将会丢失。
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setLeaveConfirmOpen(false)}
            >
              继续编辑
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setLeaveConfirmOpen(false)
                onBack()
              }}
            >
              放弃并返回
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
