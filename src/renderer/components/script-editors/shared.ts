import type { IpcRpcClient } from "renderer/lib/ipc-rpc"

export type ScriptCategory = "path" | "macro" | "music"

export type GameKeyOption = {
  label: string
  value: string
}

export type PathInfo = {
  name: string
  type: string
  target: string
  count: number | null
  region: string
  map: string
  update_time: string
  version: string
  test_mode?: boolean
}

export type PathPoint = {
  id: number
  move_mode: "WALK" | "JUMP" | string
  point_type: "PASS" | "TARGET" | string
  move_state?: string | null
  action?: string | null
  action_params?: string | null
  position: [number, number]
}

export type PathLoopSegment = {
  id: string
  name?: string
  start_point_id: number
  end_point_id: number
  loop_count: number
}

export type PathRecord = {
  info: PathInfo
  points: PathPoint[]
  loops?: PathLoopSegment[]
}

export type MacroInfo = {
  name: string
  type: "宏" | "乐谱" | string
  update_time: string
  version: string
  aspect_ratio?: string | null
}

export type MacroStep = {
  type: string
  duration?: number
  key?: string
  action?: string
  position?: [number, number]
  loop_count?: number
  loop_steps?: number
  target_game_page?: string
}

export type MacroRecord = {
  info: MacroInfo
  steps: MacroStep[]
}

export type LoadedScriptResult<T> = {
  data: T
  is_default: boolean
  is_subscribed_file: boolean
  file_paths: string[]
}

export type ScriptSaveResult<T = unknown> = {
  ok: boolean
  name: string
  file_path: string
  data: T
  path_count?: number
  macro_count?: number
  music_count?: number
}

export const DEFAULT_GAME_KEY_OPTIONS: GameKeyOption[] = [
  { label: "地图", value: "map" },
  { label: "奇想日历", value: "daily_task" },
  { label: "换装", value: "dress" },
  { label: "拍照", value: "take_photo" },
  { label: "奇迹之旅/乐园构想", value: "monthly_pass" },
  { label: "使用消耗品", value: "item" },
  { label: "活动大厅", value: "event" },
  { label: "交互", value: "interaction" },
  { label: "摇铃", value: "bell" },
  { label: "能力衍生功能1", value: "ability_derivation_world_1" },
  { label: "家园能力衍生功能1", value: "ability_derivation_1" },
  { label: "前进", value: "forward" },
  { label: "跳跃", value: "jump" },
  { label: "急坠", value: "falling" },
  { label: "冲刺", value: "sprint" },
  { label: "套装切换", value: "tab" },
  { label: "退出关卡", value: "back" },
  { label: "聊天", value: "chat" },
  { label: "钓鱼收线", value: "fishing_reel_in" },
  { label: "能力切换1", value: "ability_1" },
  { label: "能力切换2", value: "ability_2" },
  { label: "能力切换3", value: "ability_3" },
  { label: "能力切换4", value: "ability_4" },
  { label: "能力切换5", value: "ability_5" },
  { label: "能力切换6", value: "ability_6" },
  { label: "能力切换7", value: "ability_7" },
  { label: "能力切换8", value: "ability_8" },
]

export const GAME_PAGE_OPTIONS = [
  { label: "主界面", value: "主界面" },
  { label: "地图", value: "地图" },
  { label: "奇想日历", value: "奇想日历" },
  { label: "朝夕心愿", value: "朝夕心愿" },
  { label: "星海拾光", value: "星海拾光" },
  { label: "美鸭梨", value: "美鸭梨" },
  { label: "拍照", value: "拍照" },
  { label: "幻境挑战", value: "幻境挑战" },
  { label: "素材激化幻境", value: "素材激化幻境" },
  { label: "祝福闪光幻境", value: "祝福闪光幻境" },
  { label: "魔物试炼幻境", value: "魔物试炼幻境" },
  { label: "心之突破幻境", value: "心之突破幻境" },
  { label: "奇迹之旅", value: "奇迹之旅" },
  { label: "活动大厅", value: "活动大厅" },
  { label: "设置", value: "设置" },
  { label: "换装", value: "换装" },
  { label: "能力配置", value: "能力配置" },
] as const

export const KEYBOARD_KEYS = [
  "a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m",
  "n", "o", "p", "q", "r", "s", "t", "u", "v", "w", "x", "y", "z",
  "0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
  "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12",
  "space", "enter", "esc", "tab", "shift", "ctrl", "alt", "backspace",
] as const

export const MOUSE_KEY_OPTIONS = [
  { label: "左键", value: "mouse_left" },
  { label: "右键", value: "mouse_right" },
  { label: "中键", value: "mouse_middle" },
  { label: "侧键1", value: "mouse_x1" },
  { label: "侧键2", value: "mouse_x2" },
] as const

export function getGameKeyLabel(
  value: string | null | undefined,
  options: GameKeyOption[] = DEFAULT_GAME_KEY_OPTIONS
): string {
  if (!value) return ""
  const found = options.find((opt) => opt.value === value)
  return found ? found.label : value
}

export function isValidGameKey(
  value: string | null | undefined,
  options: GameKeyOption[] = DEFAULT_GAME_KEY_OPTIONS
): boolean {
  if (!value) return false
  return options.some((opt) => opt.value === value)
}

export function getCurrentTimeString(): string {
  const currentDate = new Date()
  const year = currentDate.getFullYear()
  const month = currentDate.getMonth() + 1
  const day = currentDate.getDate()
  const hours = currentDate.getHours()
  const minutes = currentDate.getMinutes()
  const seconds = currentDate.getSeconds()

  const formattedMinutes = minutes < 10 ? `0${minutes}` : `${minutes}`
  const formattedSeconds = seconds < 10 ? `0${seconds}` : `${seconds}`
  return `${year}-${month}-${day} ${hours}:${formattedMinutes}:${formattedSeconds}`
}

export function downloadJsonFile(filename: string, payload: unknown): void {
  const dataStr = JSON.stringify(payload, null, 2)
  const blob = new Blob([dataStr], { type: "application/json" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename.endsWith(".json") ? filename : `${filename}.json`
  link.click()
  URL.revokeObjectURL(url)
}

export async function fetchEditorGameKeys(
  rpcClient: IpcRpcClient
): Promise<GameKeyOption[]> {
  try {
    const result = await rpcClient.sendRequest<{ game_keys?: GameKeyOption[] }>(
      "script.editor_meta",
      {}
    )
    if (Array.isArray(result?.game_keys) && result.game_keys.length > 0) {
      return result.game_keys
    }
  } catch {
    // Fallback to built-in defaults
  }
  return DEFAULT_GAME_KEY_OPTIONS
}

export function extractErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message
  }
  if (typeof error === "string" && error.trim()) {
    return error
  }
  if (error && typeof error === "object" && "message" in error) {
    const msg = (error as { message?: unknown }).message
    if (typeof msg === "string" && msg.trim()) return msg
  }
  return fallback
}

export async function openExternalTutorialUrl(url: string): Promise<boolean> {
  try {
    const result = await window.App.launcher.openExternal(url)
    return Boolean(result?.success)
  } catch {
    return false
  }
}

export function isDefaultScriptName(name: string): boolean {
  const trimmed = name.trim()
  return (
    trimmed.startsWith("朝夕心愿_") ||
    trimmed.startsWith("星海拾光_") ||
    trimmed.startsWith("家园日常")
  )
}

export async function isSubscribedOrDefaultScriptName(
  name: string,
  rpcClient: IpcRpcClient,
  category: ScriptCategory
): Promise<boolean> {
  const trimmed = name.trim()
  if (!trimmed) return false
  if (isDefaultScriptName(trimmed)) return true
  try {
    const metadata = await window.App.launcher.getScriptsMetadata()
    if (metadata?.[trimmed]) return true
  } catch {
    // ignore metadata errors
  }
  try {
    const existing = await rpcClient.sendRequest<LoadedScriptResult<unknown>>(
      "script.get",
      { name: trimmed, category }
    )
    if (existing?.is_default || existing?.is_subscribed_file) return true
  } catch {
    // script does not exist
  }
  return false
}

export function appendCopySuffix(name: string, maxLength?: number): string {
  const trimmed = name.trim()
  if (!trimmed) return ""
  const withSuffix = trimmed.endsWith("_副本") ? trimmed : `${trimmed}_副本`
  if (maxLength && withSuffix.length > maxLength) {
    return `${trimmed.slice(0, Math.max(1, maxLength - 3))}_副本`
  }
  return withSuffix
}
