import {
  DEFAULT_GAME_KEY_OPTIONS,
  GAME_PAGE_OPTIONS,
  type GameKeyOption,
  type MacroRecord,
  type MacroStep,
  getGameKeyLabel,
  isValidGameKey,
} from "./shared"

export const MAX_LOOP_DEPTH = 8
export const MAX_EXPANDED_STEPS = 1_000_000

export const MACRO_STEP_TYPE_OPTIONS = [
  { label: "等待", value: "gap" },
  { label: "键盘", value: "keyboard" },
  { label: "游戏按键", value: "game_key" },
  { label: "鼠标", value: "mouse" },
  { label: "循环", value: "loop" },
  { label: "等待进入页面", value: "wait_game_page" },
  { label: "等待离开页面", value: "wait_not_game_page" },
  { label: "前往页面", value: "goto_game_page" },
] as const

export type MacroAnalysis = {
  maxDepth: number
  expandedSteps: number
  depths: number[]
  parentIndexes: number[]
}

export function analyzeMacroSteps(steps: MacroStep[]): MacroAnalysis {
  if (!Array.isArray(steps) || steps.length === 0) {
    throw new Error("宏必须包含至少一个步骤")
  }
  const depths = Array<number>(steps.length).fill(0)
  const parentIndexes = Array<number>(steps.length).fill(-1)

  const walk = (
    start: number,
    end: number,
    depth: number,
    parentIndex: number
  ): { maxDepth: number; expandedSteps: number } => {
    if (depth > MAX_LOOP_DEPTH) {
      throw new Error(`循环嵌套不能超过${MAX_LOOP_DEPTH}层`)
    }
    let maxDepth = depth
    let expandedSteps = 0
    let index = start
    while (index < end) {
      const step = steps[index]
      if (!step || typeof step.type !== "string") {
        throw new Error(`第${index + 1}步格式错误`)
      }
      depths[index] = depth
      parentIndexes[index] = parentIndex
      if (step.type !== "loop") {
        expandedSteps += 1
        index += 1
        continue
      }
      if (!Number.isInteger(step.loop_count) || (step.loop_count ?? 0) < 1) {
        throw new Error(`第${index + 1}步循环次数必须为正整数`)
      }
      if (!Number.isInteger(step.loop_steps) || (step.loop_steps ?? 0) < 1) {
        throw new Error(`第${index + 1}步循环范围必须至少包含1步`)
      }
      const loopSteps = step.loop_steps as number
      const loopCount = step.loop_count as number
      const bodyEnd = index + 1 + loopSteps
      if (bodyEnd > end) {
        throw new Error(`第${index + 1}步循环范围超出父循环`)
      }
      const child = walk(index + 1, bodyEnd, depth + 1, index)
      maxDepth = Math.max(maxDepth, child.maxDepth)
      expandedSteps += child.expandedSteps * loopCount
      if (expandedSteps > MAX_EXPANDED_STEPS) {
        throw new Error(`宏理论执行步骤不能超过${MAX_EXPANDED_STEPS}`)
      }
      index = bodyEnd
    }
    return { maxDepth, expandedSteps }
  }

  return { ...walk(0, steps.length, 0, -1), depths, parentIndexes }
}

export function getMacroVersion(steps: MacroStep[]): string {
  if (steps.some((step) => step.type === "game_key")) return "3.2"
  return analyzeMacroSteps(steps).maxDepth > 1 ? "3.1" : "3.0"
}

export function validateMacroData(
  data: unknown,
  gameKeyOptions: GameKeyOption[] = DEFAULT_GAME_KEY_OPTIONS,
  allowMusicType = false
): { ok: true } | { ok: false; error: string } {
  try {
    const record = data as Partial<MacroRecord> | null
    const allowedTypes = allowMusicType ? ["宏", "乐谱"] : ["宏"]
    if (!record?.info || !allowedTypes.includes(record.info.type)) {
      throw new Error(allowMusicType ? "缺少脚本信息" : "缺少宏信息")
    }
    if (!["3.0", "3.1", "3.2"].includes(record.info.version)) {
      throw new Error("宏版本必须为3.0、3.1或3.2")
    }
    const steps = record.steps ?? []
    const analysis = analyzeMacroSteps(steps)
    if (analysis.maxDepth > 1 && !["3.1", "3.2"].includes(record.info.version)) {
      throw new Error("嵌套循环宏版本必须为3.1或3.2")
    }
    const gameKeySteps = steps.filter((step) => step.type === "game_key")
    if (gameKeySteps.length > 0 && record.info.version !== "3.2") {
      throw new Error("包含游戏按键的宏版本必须为3.2")
    }
    for (const step of gameKeySteps) {
      if (!isValidGameKey(step.key, gameKeyOptions)) {
        throw new Error("请选择有效的游戏按键")
      }
      if (!["press", "release"].includes(step.action ?? "")) {
        throw new Error("游戏按键动作无效")
      }
    }
    return { ok: true }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "宏文件格式不正确",
    }
  }
}

export function createDefaultMacroStep(type: string): MacroStep {
  switch (type) {
    case "gap":
      return { type: "gap", duration: 1.0 }
    case "keyboard":
      return { type: "keyboard", key: "a", action: "press" }
    case "game_key":
      return { type: "game_key", key: "interaction", action: "press" }
    case "mouse":
      return {
        type: "mouse",
        key: "mouse_left",
        action: "press",
        position: [960, 540],
      }
    case "loop":
      return { type: "loop", loop_count: 1, loop_steps: 1 }
    case "wait_game_page":
    case "wait_not_game_page":
    case "goto_game_page":
      return { type, target_game_page: GAME_PAGE_OPTIONS[0].value }
    default:
      return { type: "gap", duration: 1.0 }
  }
}

export function containingLoopsForInsertion(
  steps: MacroStep[],
  insertAt: number
): number[] {
  const parents: number[] = []
  steps.forEach((step, index) => {
    if (step.type !== "loop") return
    const bodyEnd = index + 1 + (step.loop_steps ?? 0)
    if (insertAt > index && insertAt <= bodyEnd) {
      parents.push(index)
    }
  })
  return parents
}

export function insertMacroStepAt(
  steps: MacroStep[],
  type: string,
  insertIndex: number | null
): { steps: MacroStep[]; version: string } {
  const nextSteps = steps.map((item) => ({
    ...item,
    ...(item.position ? { position: [...item.position] as [number, number] } : {}),
  }))
  const insertAt = insertIndex === null ? nextSteps.length : insertIndex + 1
  const newStep = createDefaultMacroStep(type)
  const insertedSteps: MacroStep[] =
    type === "loop" ? [newStep, { type: "gap", duration: 0.1 }] : [newStep]

  for (const parentIndex of containingLoopsForInsertion(nextSteps, insertAt)) {
    nextSteps[parentIndex].loop_steps =
      (nextSteps[parentIndex].loop_steps ?? 0) + insertedSteps.length
  }
  nextSteps.splice(insertAt, 0, ...insertedSteps)
  return {
    steps: nextSteps,
    version: getMacroVersion(nextSteps),
  }
}

export function removeMacroStepAt(
  steps: MacroStep[],
  index: number
): { steps: MacroStep[]; version: string } {
  const nextSteps = steps.map((item) => ({
    ...item,
    ...(item.position ? { position: [...item.position] as [number, number] } : {}),
  }))
  const step = nextSteps[index]
  const removeCount = step.type === "loop" ? 1 + (step.loop_steps ?? 0) : 1

  nextSteps.forEach((candidate, loopIndex) => {
    if (candidate.type !== "loop" || loopIndex >= index) return
    const bodyEnd = loopIndex + 1 + (candidate.loop_steps ?? 0)
    if (index < bodyEnd) {
      candidate.loop_steps = Math.max(0, (candidate.loop_steps ?? 0) - removeCount)
    }
  })
  nextSteps.splice(index, removeCount)
  return {
    steps: nextSteps,
    version: nextSteps.length > 0 ? getMacroVersion(nextSteps) : "3.0",
  }
}

export function canMoveMacroStep(
  steps: MacroStep[],
  index: number,
  direction: -1 | 1
): boolean {
  const newIndex = index + direction
  if (newIndex < 0 || newIndex >= steps.length) return false
  try {
    const analysis = analyzeMacroSteps(steps)
    return (
      steps[index].type !== "loop" &&
      steps[newIndex].type !== "loop" &&
      analysis.parentIndexes[index] === analysis.parentIndexes[newIndex]
    )
  } catch {
    return false
  }
}

export function getMouseKeyName(key: string | undefined): string {
  const names: Record<string, string> = {
    mouse_left: "左键",
    mouse_right: "右键",
    mouse_middle: "中键",
    mouse_x1: "侧键1",
    mouse_x2: "侧键2",
  }
  return key ? (names[key] ?? key) : ""
}

export function getStepCNName(type: string): string {
  const names: Record<string, string> = {
    gap: "等待",
    keyboard: "键盘",
    game_key: "游戏按键",
    mouse: "鼠标",
    loop: "循环",
    wait_game_page: "等待进入",
    wait_not_game_page: "等待离开",
    goto_game_page: "前往页面",
  }
  return names[type] ?? "未知"
}

export function getStepDescription(
  step: MacroStep,
  index: number,
  gameKeyOptions: GameKeyOption[] = DEFAULT_GAME_KEY_OPTIONS
): string {
  switch (step.type) {
    case "gap":
      return `${(step.duration ?? 0).toFixed(2)}秒`
    case "keyboard":
      return `${step.action === "press" ? "按下" : "松开"} ${step.key ?? ""}`
    case "game_key":
      return `${step.action === "press" ? "按下" : "松开"} ${getGameKeyLabel(step.key, gameKeyOptions)}`
    case "mouse":
      return `${step.action === "press" ? "按下" : "松开"} ${getMouseKeyName(step.key)} 位置: (${step.position?.[0] ?? 0}, ${step.position?.[1] ?? 0})`
    case "loop": {
      const loopSteps = step.loop_steps ?? 0
      return `${step.loop_count ?? 1}次，步骤${index + 2}到步骤${index + loopSteps + 1}，${loopSteps}个步骤`
    }
    case "wait_game_page":
      return `等待进入 ${step.target_game_page ?? ""}`
    case "wait_not_game_page":
      return `等待离开 ${step.target_game_page ?? ""}`
    case "goto_game_page":
      return step.target_game_page ?? ""
    default:
      return "未知类型"
  }
}

export function createEmptyMacro(name = ""): MacroRecord {
  return {
    info: {
      name,
      type: "宏",
      update_time: "",
      version: "3.1",
      aspect_ratio: "16:9",
    },
    steps: [],
  }
}
