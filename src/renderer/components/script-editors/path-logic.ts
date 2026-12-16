import {
  DEFAULT_GAME_KEY_OPTIONS,
  type GameKeyOption,
  type PathLoopSegment,
  type PathPoint,
  type PathRecord,
  getGameKeyLabel,
  isValidGameKey,
} from "./shared"

export const NOT_TELEPORT_OFFSET = 30
export const GAMELOC_TO_PNGMAP_SCALE = 2 / 90
export const MACHINE_ACTION = "MACHINE"
export const GAME_KEY_ACTION = "GAME_KEY_CLICK"

export const POINT_TYPE_OPTIONS = [
  { label: "途径点", value: "PASS" },
  { label: "必经点", value: "TARGET" },
] as const

export const MOVE_MODE_OPTIONS = [
  { label: "步行", value: "WALK" },
  { label: "跳跃", value: "JUMP" },
] as const

export const ACTION_OPTIONS = [
  { label: "无", value: "" },
  { label: "采集", value: "PICK_UP" },
  { label: "芳间巡游", value: "FLOURISH" },
  { label: "捕虫", value: "CATCH_INSECT" },
  { label: "花套捕虫", value: "FLORAL_INSECT" },
  { label: "清洁", value: "CLEAN_ANIMAL" },
  { label: "仙子清洁", value: "FAIRY_ANIMAL" },
  { label: "钓鱼", value: "FISHING" },
  { label: "钓星", value: "FISHING_STAR" },
  { label: "摇铃", value: "RING_BELL" },
  { label: "扇子吸附", value: "SHAPESHIFTING" },
  { label: "变大", value: "BIG" },
  { label: "传送", value: "TELEPORT" },
  { label: "等待", value: "WAIT" },
  { label: "固定按键", value: "KEY_CLICK" },
  { label: "游戏按键", value: "GAME_KEY_CLICK" },
  { label: "宏", value: "MACRO" },
  { label: "械控", value: "MACHINE" },
  { label: "姜饼人", value: "SNOW" },
  { label: "引蝶", value: "SYLVAN_GLOW" },
  { label: "开启水上漫步", value: "WATER_WALK_START" },
  { label: "结束水上漫步", value: "WATER_WALK_END" },
  { label: "鉴石", value: "PICKUP_STONE" },
] as const

export const MACHINE_MODE_OPTIONS = [
  { label: "注入", value: "infuse" },
  { label: "抽取", value: "extract" },
] as const

export const ROUTE_TYPE_OPTIONS = [
  { label: "采集", value: "采集" },
  { label: "捕虫", value: "捕虫" },
  { label: "清洁", value: "清洁" },
  { label: "钓鱼", value: "钓鱼" },
  { label: "鉴石", value: "鉴石" },
  { label: "战斗", value: "战斗" },
  { label: "综合", value: "综合" },
] as const

export const MAP_NAME_TO_WORLD_KEY: Record<string, string> = {
  miraland: "w01_v13",
  starsea: "w14000000_v2",
  home: "w8000001_v1",
  wanxiang: "w4020034",
}

const LEGACY_CONVERT_PARAMS: Record<
  string,
  { offset_x: number; offset_y: number; k: number }
> = {
  miraland: { offset_x: 6717.68, offset_y: 5597.11, k: 0.02222 },
  starsea: { offset_x: 2448, offset_y: 1051, k: 0.02222 },
  home: { offset_x: 1989, offset_y: 1243, k: 0.02222 },
}

export function convertLegacyCoordinates(
  x: number,
  y: number,
  mapName: string | undefined
): { x: number; y: number } {
  if (!mapName) return { x, y }
  const params = LEGACY_CONVERT_PARAMS[mapName]
  if (!params) return { x, y }
  return {
    x: Math.round(((x - params.offset_x) / params.k) * 100) / 100,
    y: Math.round(((y - params.offset_y) / params.k) * 100) / 100,
  }
}

export function getRouteVersion(
  points: PathPoint[],
  loops: PathLoopSegment[]
): string {
  if (points.some((point) => point.action === GAME_KEY_ACTION)) return "2.2"
  return loops.length > 0 ? "2.1" : "2.0"
}

export function normalizeLoopSegment(
  segment: Partial<PathLoopSegment>
): PathLoopSegment {
  return {
    id: String(segment.id ?? ""),
    name: segment.name ?? "",
    start_point_id: Number(segment.start_point_id),
    end_point_id: Number(segment.end_point_id),
    loop_count: Number(segment.loop_count ?? 1),
  }
}

export function getLoopValidationError(
  candidateLoops: PathLoopSegment[],
  candidatePoints: PathPoint[]
): string {
  if (!Array.isArray(candidateLoops)) return "loops必须是数组"
  const pointIndex = new Map(
    candidatePoints.map((point, index) => [point.id, index])
  )
  const pointById = new Map(candidatePoints.map((point) => [point.id, point]))
  if (pointIndex.size !== candidatePoints.length) return "路线点位ID不能重复"

  const ids = new Set<string>()
  const ranges: Array<{ startIndex: number; endIndex: number; name: string }> =
    []

  for (const [segmentIndex, segment] of candidateLoops.entries()) {
    if (!segment?.id || typeof segment.id !== "string") {
      return "循环分段ID不能为空"
    }
    if (ids.has(segment.id)) return `循环分段ID重复：${segment.id}`
    ids.add(segment.id)

    const label = segment.name || segment.id
    if (!pointIndex.has(segment.start_point_id)) {
      return `循环「${label}」起点不存在`
    }
    if (!pointIndex.has(segment.end_point_id)) {
      return `循环「${label}」终点不存在`
    }
    const startIndex = pointIndex.get(segment.start_point_id) as number
    const endIndex = pointIndex.get(segment.end_point_id) as number
    if (startIndex >= endIndex) {
      return `循环「${label}」起点必须位于终点之前`
    }
    const startPoint = pointById.get(segment.start_point_id) as PathPoint
    const endPoint = pointById.get(segment.end_point_id) as PathPoint
    if (
      startPoint.point_type !== "TARGET" ||
      endPoint.point_type !== "TARGET"
    ) {
      return `循环「${label}」首尾必须是必经点`
    }
    if (!Number.isInteger(segment.loop_count) || segment.loop_count < 0) {
      return `循环「${label}」次数必须是非负整数`
    }
    if (segment.loop_count === 0 && endIndex !== candidatePoints.length - 1) {
      return `无限循环「${label}」必须结束于路线最后一个点`
    }
    if (startPoint.action !== "TELEPORT") {
      const distance =
        Math.hypot(
          startPoint.position[0] - endPoint.position[0],
          startPoint.position[1] - endPoint.position[1]
        ) * GAMELOC_TO_PNGMAP_SCALE
      if (distance >= NOT_TELEPORT_OFFSET) {
        return `循环「${label}」的起点不是传送点，且首尾距离超过客户端自动判断范围`
      }
    }
    ranges.push({
      startIndex,
      endIndex,
      name: segment.name || `第${segmentIndex + 1}个循环`,
    })
  }

  ranges.sort((a, b) => a.startIndex - b.startIndex)
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i].startIndex <= ranges[i - 1].endIndex) {
      return `循环分段不能重叠：「${ranges[i - 1].name}」与「${ranges[i].name}」`
    }
  }
  return ""
}

export function validateRouteData(
  data: unknown,
  gameKeyOptions: GameKeyOption[] = DEFAULT_GAME_KEY_OPTIONS
): boolean {
  const record = data as Partial<PathRecord> | null
  if (
    !(
      record?.info &&
      Array.isArray(record.points) &&
      record.points.length > 0
    )
  ) {
    return false
  }
  if (
    !record.points.every(
      (point) =>
        Object.hasOwn(point, "id") &&
        Array.isArray(point.position) &&
        point.position.length >= 2
    )
  ) {
    return false
  }
  const gameKeyPoints = record.points.filter(
    (point) => point.action === GAME_KEY_ACTION
  )
  if (gameKeyPoints.length > 0 && record.info.version !== "2.2") return false
  if (
    !gameKeyPoints.every((point) =>
      isValidGameKey(point.action_params, gameKeyOptions)
    )
  ) {
    return false
  }
  return !getLoopValidationError(record.loops ?? [], record.points)
}

export function normalizeLoadedRoute(raw: PathRecord): {
  record: PathRecord
  convertedLegacy: boolean
} {
  const isVersion2 = ["2.0", "2.1", "2.2"].includes(raw.info?.version ?? "")
  const mapName = raw.info?.map
  const points: PathPoint[] = (raw.points ?? []).map((point) => {
    let x = point.position[0]
    let y = point.position[1]
    if (!isVersion2 && mapName) {
      const converted = convertLegacyCoordinates(x, y, mapName)
      x = converted.x
      y = converted.y
    }
    return {
      ...point,
      position: [x, y],
    }
  })
  const loops = (raw.loops ?? []).map(normalizeLoopSegment)
  const info = {
    name: raw.info.name ?? "",
    type: raw.info.type ?? "综合",
    target: raw.info.target ?? "无",
    count: raw.info.count ?? 0,
    region: raw.info.region ?? "",
    map: raw.info.map ?? "miraland",
    update_time: raw.info.update_time ?? "",
    version: isVersion2 ? raw.info.version : "2.0",
    test_mode: Boolean(raw.info.test_mode),
  }
  return {
    record: { info, points, loops },
    convertedLegacy: !isVersion2,
  }
}

export function getLoopModeLabel(
  segment: Partial<PathLoopSegment>,
  points: PathPoint[]
): string {
  const startPoint = points.find(
    (point) => point.id === segment.start_point_id
  )
  const endPoint = points.find((point) => point.id === segment.end_point_id)
  if (!startPoint || !endPoint) return "等待选择起点和终点"
  if (startPoint.action === "TELEPORT") return "传送回循环起点"
  const distance =
    Math.hypot(
      startPoint.position[0] - endPoint.position[0],
      startPoint.position[1] - endPoint.position[1]
    ) * GAMELOC_TO_PNGMAP_SCALE
  return distance < NOT_TELEPORT_OFFSET
    ? "首尾相近，直接走回循环起点"
    : "首尾距离过远，不能形成循环"
}

export function isValidMachineMode(mode: string | null | undefined): boolean {
  return MACHINE_MODE_OPTIONS.some((opt) => opt.value === mode)
}

export function getPointTypeText(type: string): string {
  return POINT_TYPE_OPTIONS.find((opt) => opt.value === type)?.label ?? type
}

export function getMoveModeText(mode: string): string {
  return MOVE_MODE_OPTIONS.find((opt) => opt.value === mode)?.label ?? mode
}

export function getActionText(action: string | null | undefined): string {
  if (!action) return "-"
  return ACTION_OPTIONS.find((opt) => opt.value === action)?.label ?? action
}

export function getActionParamsText(
  point: PathPoint,
  gameKeyOptions: GameKeyOption[] = DEFAULT_GAME_KEY_OPTIONS
): string {
  if (!point.action_params) return "-"
  if (point.action === MACHINE_ACTION) {
    return (
      MACHINE_MODE_OPTIONS.find((opt) => opt.value === point.action_params)
        ?.label ?? point.action_params
    )
  }
  if (point.action === GAME_KEY_ACTION) {
    return getGameKeyLabel(point.action_params, gameKeyOptions)
  }
  return point.action_params
}

export function computeRouteCenter(points: PathPoint[]): {
  x: number
  y: number
} {
  if (!points || points.length === 0) return { x: 0, y: 0 }
  let minX = points[0].position[0]
  let maxX = points[0].position[0]
  let minY = points[0].position[1]
  let maxY = points[0].position[1]
  for (const point of points) {
    minX = Math.min(minX, point.position[0])
    maxX = Math.max(maxX, point.position[0])
    minY = Math.min(minY, point.position[1])
    maxY = Math.max(maxY, point.position[1])
  }
  return {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
  }
}

export type LoopPointRef = {
  segment: PathLoopSegment
  startPoint: PathPoint | undefined
  endPoint: PathPoint | undefined
}

export function captureLoopPointRefs(
  points: PathPoint[],
  loops: PathLoopSegment[]
): LoopPointRef[] {
  const pointById = new Map(points.map((point) => [point.id, point]))
  return loops.map((segment) => ({
    segment,
    startPoint: pointById.get(segment.start_point_id),
    endPoint: pointById.get(segment.end_point_id),
  }))
}

export function reindexPointsAndLoops(
  points: PathPoint[],
  loopRefs: LoopPointRef[]
): { points: PathPoint[]; loops: PathLoopSegment[] } {
  const nextPoints = points.map((point, index) => ({ ...point, id: index }))
  const oldToNew = new Map<PathPoint, PathPoint>()
  points.forEach((oldPoint, index) => {
    oldToNew.set(oldPoint, nextPoints[index])
  })
  const nextLoops: PathLoopSegment[] = []
  for (const ref of loopRefs) {
    if (!ref.startPoint || !ref.endPoint) continue
    const newStart = oldToNew.get(ref.startPoint)
    const newEnd = oldToNew.get(ref.endPoint)
    if (!newStart || !newEnd) continue
    nextLoops.push({
      ...ref.segment,
      start_point_id: newStart.id,
      end_point_id: newEnd.id,
    })
  }
  return { points: nextPoints, loops: nextLoops }
}
