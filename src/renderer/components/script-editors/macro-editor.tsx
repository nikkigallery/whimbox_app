import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Check,
  CopyPlus,
  Download,
  Edit3,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"

import { Badge } from "renderer/components/ui/badge"
import { Button } from "renderer/components/ui/button"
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
import type { IpcRpcClient } from "renderer/lib/ipc-rpc"

import {
  MACRO_STEP_TYPE_OPTIONS,
  analyzeMacroSteps,
  canMoveMacroStep,
  createEmptyMacro,
  getMacroVersion,
  getStepCNName,
  getStepDescription,
  insertMacroStepAt,
  removeMacroStepAt,
  validateMacroData,
} from "./macro-logic"
import {
  DEFAULT_GAME_KEY_OPTIONS,
  GAME_PAGE_OPTIONS,
  type GameKeyOption,
  KEYBOARD_KEYS,
  MOUSE_KEY_OPTIONS,
  type MacroRecord,
  type MacroStep,
  type ScriptSaveResult,
  appendCopySuffix,
  downloadJsonFile,
  extractErrorMessage,
  fetchEditorGameKeys,
  getCurrentTimeString,
  isSubscribedOrDefaultScriptName,
  openExternalTutorialUrl,
} from "./shared"

const MACRO_EDITOR_TUTORIAL_URL = "https://docs.qq.com/doc/DRVFHU0VzbFFZT2xN"

type MacroEditorProps = {
  rpcClient: IpcRpcClient
  initialData?: MacroRecord | null
  originalName?: string | null
  isSubscribedOrDefault?: boolean
  onBack: () => void
  onSaved?: (savedName: string) => void
}

const STEP_BADGE_CLASS: Record<string, string> = {
  gap: "bg-slate-500 text-white border-transparent",
  keyboard: "bg-sky-500 text-white border-transparent",
  game_key: "bg-amber-500 text-white border-transparent",
  mouse: "bg-emerald-500 text-white border-transparent",
  loop: "bg-orange-500 text-white border-transparent",
  wait_game_page: "bg-rose-500 text-white border-transparent",
  wait_not_game_page: "bg-amber-600 text-white border-transparent",
  goto_game_page: "bg-indigo-500 text-white border-transparent",
}

function StepTypeMenu({
  label,
  compact = false,
  onSelect,
}: {
  label: string
  compact?: boolean
  onSelect: (type: string) => void
}) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false)
      }
    }
    document.addEventListener("mousedown", handlePointerDown)
    return () => document.removeEventListener("mousedown", handlePointerDown)
  }, [open])

  return (
    <div ref={containerRef} className="relative inline-flex">
      {compact ? (
        <button
          type="button"
          title={label}
          onClick={() => setOpen((prev) => !prev)}
          className="flex h-6 w-6 items-center justify-center rounded-full border border-pink-400 bg-white text-pink-500 shadow-xs transition hover:bg-pink-50 dark:border-pink-500/70 dark:bg-slate-900 dark:text-pink-300 dark:hover:bg-pink-500/15"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      ) : (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setOpen((prev) => !prev)}
          className="border-pink-200 text-pink-600 hover:bg-pink-50 dark:border-pink-800 dark:text-pink-300 dark:hover:bg-pink-500/15"
        >
          <Plus className="h-4 w-4" />
          {label}
        </Button>
      )}
      {open ? (
        <div className="absolute right-0 top-full z-40 mt-1.5 min-w-[144px] rounded-lg border border-pink-200/70 bg-white p-1 shadow-lg dark:border-pink-800/60 dark:bg-slate-900">
          {MACRO_STEP_TYPE_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => {
                setOpen(false)
                onSelect(option.value)
              }}
              className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:bg-pink-50 hover:text-pink-700 dark:text-slate-200 dark:hover:bg-pink-500/15 dark:hover:text-pink-200"
            >
              {option.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function MacroEditor({
  rpcClient,
  initialData,
  originalName = null,
  isSubscribedOrDefault = false,
  onBack,
  onSaved,
}: MacroEditorProps) {
  const [macroData, setMacroData] = useState<MacroRecord>(() =>
    initialData
      ? JSON.parse(JSON.stringify(initialData))
      : createEmptyMacro()
  )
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

  const [editingStepIndex, setEditingStepIndex] = useState<number>(-1)
  const [editingStep, setEditingStep] = useState<MacroStep | null>(null)
  const [deleteStepIndex, setDeleteStepIndex] = useState<number | null>(null)
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false)
  const [saveAsOpen, setSaveAsOpen] = useState(false)
  const [saveAsName, setSaveAsName] = useState("")
  const [saveAsConflictHint, setSaveAsConflictHint] = useState("")
  const [overwriteConfirm, setOverwriteConfirm] = useState<{
    name: string
    payload: MacroRecord
    origName: string | null
    isSubscribedOrDefault: boolean
  } | null>(null)

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    void fetchEditorGameKeys(rpcClient).then(setGameKeyOptions)
  }, [rpcClient])

  const stepDepths = useMemo(() => {
    if (macroData.steps.length === 0) return []
    try {
      return analyzeMacroSteps(macroData.steps).depths
    } catch {
      return macroData.steps.map(() => 0)
    }
  }, [macroData.steps])

  const updateInfo = (patch: Partial<MacroRecord["info"]>) => {
    setMacroData((prev) => ({
      ...prev,
      info: { ...prev.info, ...patch },
    }))
    setIsDirty(true)
  }

  const handleImportFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result ?? "")) as MacroRecord
        const check = validateMacroData(parsed, gameKeyOptions, false)
        if (!check.ok) {
          toast.error(check.error)
          return
        }
        setMacroData(parsed)
        setEditingStepIndex(-1)
        setEditingStep(null)
        setIsDirty(true)
        toast.success("宏文件加载成功")
      } catch {
        toast.error("JSON文件解析失败")
      }
    }
    reader.readAsText(file)
  }

  const handleAddStep = (type: string, insertIndex: number | null) => {
    if (editingStepIndex !== -1) {
      toast.warning("请先完成或取消当前正在编辑的步骤")
      return
    }
    const next = insertMacroStepAt(macroData.steps, type, insertIndex)
    setMacroData((prev) => ({
      ...prev,
      info: { ...prev.info, version: next.version },
      steps: next.steps,
    }))
    setIsDirty(true)
    toast.success(
      type === "loop" ? "循环和一个默认子步骤已添加" : "步骤添加成功"
    )
  }

  const startEditStep = (index: number) => {
    const target = macroData.steps[index]
    const cloned = JSON.parse(JSON.stringify(target)) as MacroStep
    if (cloned.type === "mouse" && !Array.isArray(cloned.position)) {
      cloned.position = [960, 540]
    }
    setEditingStepIndex(index)
    setEditingStep(cloned)
  }

  const cancelEditStep = () => {
    setEditingStepIndex(-1)
    setEditingStep(null)
  }

  const saveEditStep = () => {
    if (editingStepIndex < 0 || !editingStep) return
    const nextSteps = macroData.steps.map((step, idx) =>
      idx === editingStepIndex ? editingStep : step
    )
    const candidateVersion = (() => {
      try {
        return getMacroVersion(nextSteps)
      } catch {
        return macroData.info.version
      }
    })()
    const candidate: MacroRecord = {
      ...macroData,
      info: { ...macroData.info, version: candidateVersion },
      steps: nextSteps,
    }
    const check = validateMacroData(candidate, gameKeyOptions, false)
    if (!check.ok) {
      toast.error(check.error)
      return
    }
    setMacroData(candidate)
    setEditingStepIndex(-1)
    setEditingStep(null)
    setIsDirty(true)
    toast.success("步骤已更新")
  }

  const confirmDeleteStep = () => {
    if (deleteStepIndex === null) return
    const next = removeMacroStepAt(macroData.steps, deleteStepIndex)
    setMacroData((prev) => ({
      ...prev,
      info: { ...prev.info, version: next.version },
      steps: next.steps,
    }))
    setDeleteStepIndex(null)
    setEditingStepIndex(-1)
    setEditingStep(null)
    setIsDirty(true)
    toast.success("删除成功")
  }

  const handleMoveStep = (index: number, direction: -1 | 1) => {
    if (!canMoveMacroStep(macroData.steps, index, direction)) {
      toast.warning("循环块只能通过修改范围调整；普通步骤只能在同一循环层级移动")
      return
    }
    const newIndex = index + direction
    const nextSteps = [...macroData.steps]
    const temp = nextSteps[index]
    nextSteps[index] = nextSteps[newIndex]
    nextSteps[newIndex] = temp
    setMacroData((prev) => ({ ...prev, steps: nextSteps }))
    setIsDirty(true)
  }

  const buildPreparedPayload = (overrideName?: string): MacroRecord | null => {
    if (editingStepIndex !== -1) {
      toast.warning("请先保存或取消当前编辑中的步骤")
      return null
    }
    const name = (overrideName ?? macroData.info.name).trim()
    if (!name) {
      toast.warning("请先设置宏名称")
      return null
    }
    if (name.startsWith("我的宏_")) {
      toast.warning("请修改一个合适的宏名称")
      return null
    }
    let version = macroData.info.version
    try {
      version = getMacroVersion(macroData.steps)
    } catch (error) {
      toast.error(extractErrorMessage(error, "宏步骤校验失败"))
      return null
    }
    const prepared: MacroRecord = {
      ...macroData,
      info: {
        ...macroData.info,
        name,
        type: "宏",
        version,
        update_time: getCurrentTimeString(),
      },
    }
    const check = validateMacroData(prepared, gameKeyOptions, false)
    if (!check.ok) {
      toast.error(check.error)
      return null
    }
    return prepared
  }

  const handleExport = () => {
    const prepared = buildPreparedPayload()
    if (!prepared) return
    setMacroData(prepared)
    downloadJsonFile(prepared.info.name, prepared)
    toast.success("导出成功")
  }

  const executeSave = async (
    payload: MacroRecord,
    origName: string | null,
    overwrite: boolean,
    keepReadOnlyOrigin = false
  ) => {
    setSaving(true)
    try {
      const result = await rpcClient.sendRequest<ScriptSaveResult<MacroRecord>>(
        "script.save",
        {
          category: "macro",
          data: payload,
          original_name: origName ?? undefined,
          overwrite,
        }
      )
      setMacroData(result.data ?? payload)
      setCurrentOriginalName(result.name)
      setReadOnlyOrigin(keepReadOnlyOrigin)
      setIsDirty(false)
      setSaveAsOpen(false)
      setSaveAsConflictHint("")
      setOverwriteConfirm(null)
      toast.success(`已保存到本地：${result.name}`)
      onSaved?.(result.name)
    } catch (error) {
      const message = extractErrorMessage(error, "保存宏失败")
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
    const base = macroData.info.name.trim()
    const conflict =
      (readOnlyOrigin && base === (currentOriginalName ?? "")) ||
      (await isSubscribedOrDefaultScriptName(base, rpcClient, "macro"))
    if (conflict) {
      setSaveAsConflictHint(
        `宏名称「${base}」与订阅/内置脚本重复，请修改名称保存为新副本`
      )
      setSaveAsName(appendCopySuffix(base, 20))
    } else {
      setSaveAsConflictHint("")
      setSaveAsName(base ? appendCopySuffix(base, 20) : "")
    }
    setSaveAsOpen(true)
  }

  const handlePrimarySave = async () => {
    const prepared = buildPreparedPayload()
    if (!prepared) return
    const isProtected =
      (readOnlyOrigin &&
        prepared.info.name === (currentOriginalName ?? "")) ||
      (await isSubscribedOrDefaultScriptName(
        prepared.info.name,
        rpcClient,
        "macro"
      ))
    if (isProtected) {
      setOverwriteConfirm({
        name: prepared.info.name,
        payload: prepared,
        origName: currentOriginalName,
        isSubscribedOrDefault: true,
      })
      return
    }
    void executeSave(prepared, currentOriginalName, false, false)
  }

  const handleConfirmSaveAs = async () => {
    const trimmed = saveAsName.trim()
    if (!trimmed) {
      toast.warning("请输入新的宏名称")
      return
    }
    const conflict = await isSubscribedOrDefaultScriptName(
      trimmed,
      rpcClient,
      "macro"
    )
    if (conflict) {
      setSaveAsConflictHint(
        `宏名称「${trimmed}」与订阅/内置脚本重复，请修改名称保存为新副本`
      )
      setSaveAsName(appendCopySuffix(trimmed, 20))
      return
    }
    const prepared = buildPreparedPayload(trimmed)
    if (!prepared) return
    void executeSave(prepared, null, false, false)
  }

  const handleRequestBack = () => {
    if (isDirty) {
      setLeaveConfirmOpen(true)
      return
    }
    onBack()
  }

  const deleteStepTarget =
    deleteStepIndex !== null ? macroData.steps[deleteStepIndex] : null

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json"
        onChange={handleImportFile}
        className="hidden"
      />

      {/* 顶部工具栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-pink-100/80 bg-white/95 px-4 py-3 shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
        <div className="flex items-center gap-2.5">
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
            宏编辑器
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              void openExternalTutorialUrl(MACRO_EDITOR_TUTORIAL_URL).then(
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
          <Badge variant="outline" className="text-xs font-normal">
            v{macroData.info.version}
          </Badge>
          {isDirty ? (
            <Badge className="border-pink-200 bg-pink-50 text-pink-600 dark:border-pink-700/60 dark:bg-pink-500/15 dark:text-pink-300">
              未保存
            </Badge>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-4 w-4" />
            导入JSON
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExport}
          >
            <Download className="h-4 w-4" />
            导出JSON
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saving}
            onClick={() => void openSaveAsDialog()}
          >
            <CopyPlus className="h-4 w-4" />
            另存为
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={saving}
            onClick={() => void handlePrimarySave()}
            className="bg-pink-500 text-white hover:bg-pink-600"
          >
            <Save className="h-4 w-4" />
            保存
          </Button>
        </div>
      </div>

      {/* 基础信息栏 */}
      <div className="flex flex-wrap items-center gap-6 rounded-2xl border border-pink-100/80 bg-white/95 px-4 py-3 shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
        <div className="flex min-w-[260px] flex-1 max-w-md items-center gap-2.5">
          <label
            htmlFor="macro-name-input"
            className="shrink-0 text-sm font-medium text-slate-700 dark:text-slate-200"
          >
            宏名称
          </label>
          <div className="relative flex-1">
            <Input
              id="macro-name-input"
              value={macroData.info.name}
              maxLength={20}
              placeholder="请输入宏名称"
              onChange={(event) => updateInfo({ name: event.target.value })}
              className="h-8 pr-12 text-sm"
            />
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">
              {macroData.info.name.length}/20
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
            分辨率比例
          </span>
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800/80">
            {[
              { label: "16:9", value: "16:9" },
              { label: "16:10", value: "16:10" },
              { label: "任意", value: null },
            ].map((option) => {
              const active =
                (macroData.info.aspect_ratio ?? null) === option.value
              return (
                <button
                  key={option.label}
                  type="button"
                  onClick={() => updateInfo({ aspect_ratio: option.value })}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                    active
                      ? "bg-pink-500 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  {option.label}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* 步骤列表卡片 */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-pink-100/80 bg-white/95 shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            步骤列表（共 {macroData.steps.length} 步）
          </span>
          <StepTypeMenu
            label="在开头添加步骤"
            onSelect={(type) => handleAddStep(type, -1)}
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {macroData.steps.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center gap-2 text-sm text-slate-400">
              <p>暂无步骤，点击右上角「在开头添加步骤」开始编辑</p>
            </div>
          ) : (
            <div className="flex flex-col">
              {macroData.steps.map((step, index) => {
                const depth = stepDepths[index] ?? 0
                const isEditing = editingStepIndex === index
                return (
                  <div key={`step-${index}`}>
                    {index > 0 ? (
                      <div className="group my-1 flex h-4 items-center gap-2 px-4 opacity-0 transition-opacity hover:opacity-100 focus-within:opacity-100">
                        <span className="h-px flex-1 bg-pink-300 dark:bg-pink-700" />
                        <StepTypeMenu
                          label="在此处插入步骤"
                          compact
                          onSelect={(type) => handleAddStep(type, index - 1)}
                        />
                        <span className="h-px flex-1 bg-pink-300 dark:bg-pink-700" />
                      </div>
                    ) : null}

                    <div
                      style={{ marginLeft: `${depth * 28}px` }}
                      className={`flex items-start gap-3 rounded-xl border p-2.5 transition ${
                        isEditing
                          ? "border-pink-400 bg-pink-50/40 dark:border-pink-500 dark:bg-pink-500/10"
                          : "border-slate-200/80 bg-white hover:border-pink-200 hover:shadow-xs dark:border-slate-800 dark:bg-slate-900 dark:hover:border-pink-800/60"
                      } ${depth > 0 ? "border-l-[3px] border-l-amber-400" : ""}`}
                    >
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-pink-500 text-xs font-bold text-white">
                        {index + 1}
                      </div>

                      <div className="min-w-0 flex-1">
                        {!isEditing ? (
                          <div className="flex min-h-7 flex-wrap items-center gap-2.5">
                            <Badge
                              className={
                                STEP_BADGE_CLASS[step.type] ??
                                "bg-slate-500 text-white"
                              }
                            >
                              {getStepCNName(step.type)}
                            </Badge>
                            <span className="text-sm text-slate-700 dark:text-slate-200">
                              {getStepDescription(step, index, gameKeyOptions)}
                            </span>
                          </div>
                        ) : editingStep ? (
                          <div className="flex flex-col gap-3 py-1">
                            <div className="flex flex-wrap items-center gap-3 text-sm">
                              <span className="w-20 shrink-0 text-right text-slate-500 dark:text-slate-400">
                                类型
                              </span>
                              <Badge
                                className={
                                  STEP_BADGE_CLASS[editingStep.type] ??
                                  "bg-slate-500 text-white"
                                }
                              >
                                {getStepCNName(editingStep.type)}
                              </Badge>
                            </div>

                            {editingStep.type === "gap" ? (
                              <div className="flex items-center gap-3 text-sm">
                                <span className="w-20 shrink-0 text-right text-slate-500 dark:text-slate-400">
                                  等待时长
                                </span>
                                <Input
                                  type="number"
                                  min={0}
                                  step={0.1}
                                  value={editingStep.duration ?? 0}
                                  onChange={(event) =>
                                    setEditingStep({
                                      ...editingStep,
                                      duration: Math.max(
                                        0,
                                        Number(event.target.value) || 0
                                      ),
                                    })
                                  }
                                  className="h-8 w-32"
                                />
                                <span className="text-slate-500">秒</span>
                              </div>
                            ) : null}

                            {editingStep.type === "keyboard" ? (
                              <>
                                <div className="flex items-center gap-3 text-sm">
                                  <span className="w-20 shrink-0 text-right text-slate-500 dark:text-slate-400">
                                    按键
                                  </span>
                                  <Select
                                    value={editingStep.key ?? "a"}
                                    onValueChange={(value) =>
                                      setEditingStep({
                                        ...editingStep,
                                        key: value,
                                      })
                                    }
                                  >
                                    <SelectTrigger
                                      size="sm"
                                      className="w-44 bg-white dark:bg-slate-900"
                                    >
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {KEYBOARD_KEYS.map((key) => (
                                        <SelectItem key={key} value={key}>
                                          {key}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>
                                <div className="flex items-center gap-3 text-sm">
                                  <span className="w-20 shrink-0 text-right text-slate-500 dark:text-slate-400">
                                    动作
                                  </span>
                                  <div className="inline-flex gap-2">
                                    {(["press", "release"] as const).map(
                                      (act) => (
                                        <Button
                                          key={act}
                                          type="button"
                                          size="sm"
                                          variant={
                                            editingStep.action === act
                                              ? "default"
                                              : "outline"
                                          }
                                          onClick={() =>
                                            setEditingStep({
                                              ...editingStep,
                                              action: act,
                                            })
                                          }
                                        >
                                          {act === "press" ? "按下" : "松开"}
                                        </Button>
                                      )
                                    )}
                                  </div>
                                </div>
                              </>
                            ) : null}

                            {editingStep.type === "game_key" ? (
                              <>
                                <div className="flex items-center gap-3 text-sm">
                                  <span className="w-20 shrink-0 text-right text-slate-500 dark:text-slate-400">
                                    游戏按键
                                  </span>
                                  <Select
                                    value={editingStep.key ?? "interaction"}
                                    onValueChange={(value) =>
                                      setEditingStep({
                                        ...editingStep,
                                        key: value,
                                      })
                                    }
                                  >
                                    <SelectTrigger
                                      size="sm"
                                      className="w-56 bg-white dark:bg-slate-900"
                                    >
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {gameKeyOptions.map((option) => (
                                        <SelectItem
                                          key={option.value}
                                          value={option.value}
                                        >
                                          {option.label}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>
                                <div className="flex items-center gap-3 text-sm">
                                  <span className="w-20 shrink-0 text-right text-slate-500 dark:text-slate-400">
                                    动作
                                  </span>
                                  <div className="inline-flex gap-2">
                                    {(["press", "release"] as const).map(
                                      (act) => (
                                        <Button
                                          key={act}
                                          type="button"
                                          size="sm"
                                          variant={
                                            editingStep.action === act
                                              ? "default"
                                              : "outline"
                                          }
                                          onClick={() =>
                                            setEditingStep({
                                              ...editingStep,
                                              action: act,
                                            })
                                          }
                                        >
                                          {act === "press" ? "按下" : "松开"}
                                        </Button>
                                      )
                                    )}
                                  </div>
                                </div>
                              </>
                            ) : null}

                            {editingStep.type === "mouse" ? (
                              <>
                                <div className="flex items-center gap-3 text-sm">
                                  <span className="w-20 shrink-0 text-right text-slate-500 dark:text-slate-400">
                                    按键
                                  </span>
                                  <Select
                                    value={editingStep.key ?? "mouse_left"}
                                    onValueChange={(value) =>
                                      setEditingStep({
                                        ...editingStep,
                                        key: value,
                                      })
                                    }
                                  >
                                    <SelectTrigger
                                      size="sm"
                                      className="w-44 bg-white dark:bg-slate-900"
                                    >
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {MOUSE_KEY_OPTIONS.map((opt) => (
                                        <SelectItem
                                          key={opt.value}
                                          value={opt.value}
                                        >
                                          {opt.label}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>
                                <div className="flex items-center gap-3 text-sm">
                                  <span className="w-20 shrink-0 text-right text-slate-500 dark:text-slate-400">
                                    动作
                                  </span>
                                  <div className="inline-flex gap-2">
                                    {(["press", "release"] as const).map(
                                      (act) => (
                                        <Button
                                          key={act}
                                          type="button"
                                          size="sm"
                                          variant={
                                            editingStep.action === act
                                              ? "default"
                                              : "outline"
                                          }
                                          onClick={() =>
                                            setEditingStep({
                                              ...editingStep,
                                              action: act,
                                            })
                                          }
                                        >
                                          {act === "press" ? "按下" : "松开"}
                                        </Button>
                                      )
                                    )}
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-3 text-sm">
                                  <span className="w-20 shrink-0 text-right text-slate-500 dark:text-slate-400">
                                    坐标
                                  </span>
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs text-slate-500">
                                      X
                                    </span>
                                    <Input
                                      type="number"
                                      min={0}
                                      max={1920}
                                      value={editingStep.position?.[0] ?? 960}
                                      onChange={(event) =>
                                        setEditingStep({
                                          ...editingStep,
                                          position: [
                                            Number(event.target.value) || 0,
                                            editingStep.position?.[1] ?? 540,
                                          ],
                                        })
                                      }
                                      className="h-8 w-24"
                                    />
                                    <span className="text-xs text-slate-500">
                                      Y
                                    </span>
                                    <Input
                                      type="number"
                                      min={0}
                                      max={1080}
                                      value={editingStep.position?.[1] ?? 540}
                                      onChange={(event) =>
                                        setEditingStep({
                                          ...editingStep,
                                          position: [
                                            editingStep.position?.[0] ?? 960,
                                            Number(event.target.value) || 0,
                                          ],
                                        })
                                      }
                                      className="h-8 w-24"
                                    />
                                  </div>
                                </div>
                              </>
                            ) : null}

                            {editingStep.type === "loop" ? (
                              <div className="flex flex-wrap items-center gap-4 text-sm">
                                <div className="flex items-center gap-2">
                                  <span className="w-20 shrink-0 text-right text-slate-500 dark:text-slate-400">
                                    循环次数
                                  </span>
                                  <Input
                                    type="number"
                                    min={1}
                                    value={editingStep.loop_count ?? 1}
                                    onChange={(event) =>
                                      setEditingStep({
                                        ...editingStep,
                                        loop_count: Math.max(
                                          1,
                                          Math.floor(
                                            Number(event.target.value) || 1
                                          )
                                        ),
                                      })
                                    }
                                    className="h-8 w-24"
                                  />
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-slate-500 dark:text-slate-400">
                                    循环步骤数
                                  </span>
                                  <Input
                                    type="number"
                                    min={1}
                                    value={editingStep.loop_steps ?? 1}
                                    onChange={(event) =>
                                      setEditingStep({
                                        ...editingStep,
                                        loop_steps: Math.max(
                                          1,
                                          Math.floor(
                                            Number(event.target.value) || 1
                                          )
                                        ),
                                      })
                                    }
                                    className="h-8 w-24"
                                  />
                                </div>
                              </div>
                            ) : null}

                            {[
                              "wait_game_page",
                              "wait_not_game_page",
                              "goto_game_page",
                            ].includes(editingStep.type) ? (
                              <div className="flex items-center gap-3 text-sm">
                                <span className="w-20 shrink-0 text-right text-slate-500 dark:text-slate-400">
                                  目标页面
                                </span>
                                <Select
                                  value={
                                    editingStep.target_game_page ??
                                    GAME_PAGE_OPTIONS[0].value
                                  }
                                  onValueChange={(value) =>
                                    setEditingStep({
                                      ...editingStep,
                                      target_game_page: value,
                                    })
                                  }
                                >
                                  <SelectTrigger
                                    size="sm"
                                    className="w-52 bg-white dark:bg-slate-900"
                                  >
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {GAME_PAGE_OPTIONS.map((page) => (
                                      <SelectItem
                                        key={page.value}
                                        value={page.value}
                                      >
                                        {page.label}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                            ) : null}

                            <div className="flex items-center gap-2 pl-[92px]">
                              <Button
                                type="button"
                                size="sm"
                                onClick={saveEditStep}
                                className="bg-emerald-500 text-white hover:bg-emerald-600"
                              >
                                <Check className="h-3.5 w-3.5" />
                                确认
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={cancelEditStep}
                              >
                                <X className="h-3.5 w-3.5" />
                                取消
                              </Button>
                            </div>
                          </div>
                        ) : null}
                      </div>

                      {!isEditing ? (
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="outline"
                            title="编辑"
                            onClick={() => startEditStep(index)}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="outline"
                            title="上移"
                            disabled={!canMoveMacroStep(macroData.steps, index, -1)}
                            onClick={() => handleMoveStep(index, -1)}
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="outline"
                            title="下移"
                            disabled={!canMoveMacroStep(macroData.steps, index, 1)}
                            onClick={() => handleMoveStep(index, 1)}
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="outline"
                            title="删除"
                            onClick={() => setDeleteStepIndex(index)}
                            className="text-rose-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                )
              })}

              <div className="mt-2 flex h-7 items-center gap-2 px-4 opacity-70 transition-opacity hover:opacity-100 focus-within:opacity-100">
                <span className="h-px flex-1 bg-pink-200 dark:bg-pink-800" />
                <StepTypeMenu
                  label="在末尾添加步骤"
                  compact
                  onSelect={(type) => handleAddStep(type, null)}
                />
                <span className="h-px flex-1 bg-pink-200 dark:bg-pink-800" />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 删除步骤确认 */}
      <Dialog
        open={deleteStepIndex !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteStepIndex(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>确认删除步骤</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {deleteStepTarget?.type === "loop"
              ? `确认删除整个循环及其 ${deleteStepTarget.loop_steps ?? 0} 个子步骤？`
              : "确认删除此步骤？"}
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteStepIndex(null)}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={confirmDeleteStep}
            >
              确定删除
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
            <DialogTitle>宏另存为</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-2 py-2">
            {saveAsConflictHint ? (
              <p className="text-xs text-amber-600 dark:text-amber-300">
                {saveAsConflictHint}
              </p>
            ) : null}
            <Input
              value={saveAsName}
              maxLength={20}
              placeholder="请输入新的宏名称"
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
                : "存在同名脚本"}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {overwriteConfirm?.isSubscribedOrDefault
              ? `「${overwriteConfirm.name}」为订阅或内置脚本，是否确定覆盖保存？如需保留原脚本，请取消并使用「另存为」。`
              : `本地已存在名为「${overwriteConfirm?.name}」的脚本，是否覆盖保存？`}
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

      {/* 未保存返回确认 */}
      <Dialog open={leaveConfirmOpen} onOpenChange={setLeaveConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>放弃未保存的修改？</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            当前宏还有未保存的修改，返回列表后这些修改将会丢失。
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
