import {
  Cloud,
  Edit3,
  HardDrive,
  Play,
  Share2,
  Shield,
  Square,
  Trash2,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"

import { MacroEditor } from "renderer/components/script-editors/macro-editor"
import { MusicEditor } from "renderer/components/script-editors/music-editor"
import { PathEditor } from "renderer/components/script-editors/path-editor"
import {
  type LoadedScriptResult,
  type MacroRecord,
  type PathRecord,
  extractErrorMessage,
} from "renderer/components/script-editors/shared"
import { ScrollCenterLayout } from "renderer/components/scroll-center-layout"
import { Badge } from "renderer/components/ui/badge"
import { Button } from "renderer/components/ui/button"
import { Checkbox } from "renderer/components/ui/checkbox"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "renderer/components/ui/combobox"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "renderer/components/ui/dialog"
import { Input } from "renderer/components/ui/input"
import { Spinner } from "renderer/components/ui/spinner"
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "renderer/components/ui/table"
import { Textarea } from "renderer/components/ui/textarea"
import { apiClient } from "renderer/lib/api-client"
import type { IpcRpcClient } from "renderer/lib/ipc-rpc"
import { cn } from "renderer/lib/utils"

type ScriptMode = "path" | "macro" | "music"
type ScriptAction = "run" | "record"

type ScriptSource = "cloud" | "local" | "default"

type ScriptRow = {
  name: string
  type?: string
  target?: string
  count?: number
  region?: string
  map?: string
  loopCount?: number
  source: ScriptSource
}

type DeleteTarget = {
  name: string
  subscribedScriptId: number | null
}

type ActiveEditorState =
  | {
      kind: "path"
      initialData: PathRecord | null
      originalName: string | null
      isSubscribedOrDefault: boolean
    }
  | {
      kind: "macro"
      initialData: MacroRecord | null
      originalName: string | null
      isSubscribedOrDefault: boolean
    }
  | {
      kind: "music"
    }
  | null

type ScriptSelectPageProps = {
  mode: ScriptMode
  rpcClient: IpcRpcClient
  sessionId: string | null
  rpcState: "idle" | "connecting" | "open" | "closed" | "error"
}

const PATH_TYPES = ["不限", "采集", "捕虫", "清洁", "战斗", "钓鱼", "鉴石", "综合"]

const toolIdMap: Record<ScriptMode, string> = {
  path: "nikki.load_path",
  macro: "nikki.run_macro",
  music: "nikki.play_music",
}

const recordToolIdMap: Partial<Record<ScriptMode, string>> = {
  path: "nikki.record_path",
  macro: "nikki.record_macro",
}

const recordLabelMap: Record<"path" | "macro", string> = {
  path: "录制路线",
  macro: "录制宏",
}

const titleMap: Record<ScriptMode, string> = {
  path: "自动跑图",
  macro: "键鼠宏",
  music: "自动演奏",
}

const deleteLabelMap: Record<ScriptMode, string> = {
  path: "删除路线",
  macro: "删除宏",
  music: "删除乐谱",
}

const namePlaceholderMap: Record<ScriptMode, string> = {
  path: "路线名称",
  macro: "宏名称",
  music: "乐谱名称",
}

const showDefaultLabelMap: Record<"path" | "macro", string> = {
  path: "显示一条龙路线",
  macro: "显示一条龙宏",
}

const normalizeScripts = (
  payload: unknown,
  subscribedNames: Set<string>,
): ScriptRow[] => {
  if (!payload) return []
  const list = Array.isArray(payload)
    ? payload
    : typeof payload === "object" &&
        payload !== null &&
        Array.isArray((payload as { items?: unknown }).items)
      ? (payload as { items: unknown[] }).items
      : []
  const rows = list
    .map((item): ScriptRow | null => {
      if (!item || typeof item !== "object") return null
      const record = item as Record<string, unknown>
      const info =
        record.info && typeof record.info === "object"
          ? (record.info as Record<string, unknown>)
          : record
      const name = typeof info.name === "string" ? info.name : ""
      if (!name) return null
      const rawSource = typeof record.source === "string" ? record.source : ""
      const source: ScriptSource =
        rawSource === "default"
          ? "default"
          : rawSource === "cloud" || subscribedNames.has(name)
            ? "cloud"
            : "local"
      return {
        name,
        type: typeof info.type === "string" ? info.type : undefined,
        target: typeof info.target === "string" ? info.target : undefined,
        count: typeof info.count === "number" ? info.count : undefined,
        region: typeof info.region === "string" ? info.region : undefined,
        map: typeof info.map === "string" ? info.map : undefined,
        loopCount: Array.isArray(record.loops) ? record.loops.length : 0,
        source,
      }
    })
    .filter((item): item is ScriptRow => item !== null)
  return rows
}

function ScriptSourceBadge({ source }: { source: ScriptSource }) {
  if (source === "cloud") {
    return (
      <Badge className="gap-1 border-sky-200 bg-sky-50 px-1.5 py-0 text-[11px] font-medium text-sky-700 dark:border-sky-800/70 dark:bg-sky-500/15 dark:text-sky-300">
        <Cloud className="size-3" />
        云端
      </Badge>
    )
  }
  if (source === "default") {
    return (
      <Badge className="gap-1 border-violet-200 bg-violet-50 px-1.5 py-0 text-[11px] font-medium text-violet-700 dark:border-violet-800/70 dark:bg-violet-500/15 dark:text-violet-300">
        <Shield className="size-3" />
        内置
      </Badge>
    )
  }
  return (
    <Badge className="gap-1 border-pink-200 bg-pink-50 px-1.5 py-0 text-[11px] font-medium text-pink-700 dark:border-pink-800/70 dark:bg-pink-500/15 dark:text-pink-300">
      <HardDrive className="size-3" />
      本地
    </Badge>
  )
}

export function ScriptSelectPage({
  mode,
  rpcClient,
  sessionId,
  rpcState,
}: ScriptSelectPageProps) {
  const [loading, setLoading] = useState(true)
  const [scripts, setScripts] = useState<ScriptRow[]>([])
  const [error, setError] = useState<string>("")
  const [selectedName, setSelectedName] = useState<string | null>(null)
  const [isRunning, setIsRunning] = useState(false)
  const [runningTaskId, setRunningTaskId] = useState<string | null>(null)
  const [runningAction, setRunningAction] = useState<ScriptAction | null>(null)
  const [runningScriptName, setRunningScriptName] = useState<string | null>(null)
  const [isStopping, setIsStopping] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [shareTarget, setShareTarget] = useState<ScriptRow | null>(null)
  const [shareDescription, setShareDescription] = useState("")
  const [sharing, setSharing] = useState(false)
  const [activeEditor, setActiveEditor] = useState<ActiveEditorState>(null)
  const [openingEditor, setOpeningEditor] = useState(false)

  const [nameFilter, setNameFilter] = useState("")
  const [targetFilter, setTargetFilter] = useState("")
  const [typeFilter, setTypeFilter] = useState("不限")
  const [countFilter, setCountFilter] = useState("")
  const [showDefault, setShowDefault] = useState(false)

  const showDefaultToggle = mode !== "music"
  const runToolId = toolIdMap[mode]
  const recordToolId = recordToolIdMap[mode] ?? null

  const loadScripts = async (opts?: { silent?: boolean }) => {
    const silent = opts?.silent === true
    if (!silent) setLoading(true)
    if (!silent) setError("")
    try {
      const params =
        mode === "path"
          ? {
              name: nameFilter.trim() || undefined,
              target: targetFilter.trim() || undefined,
              type: typeFilter === "不限" ? undefined : typeFilter,
              count: (() => {
                if (countFilter.trim().length === 0) return undefined
                const parsed = Number(countFilter)
                return Number.isNaN(parsed) ? undefined : parsed
              })(),
              show_default: showDefault,
            }
          : {
              name: nameFilter.trim() || undefined,
              is_play_music: mode === "music",
              show_default: showDefault,
            }
      const method = mode === "path" ? "script.query_path" : "script.query_macro"
      const [result, scriptsMetadata] = await Promise.all([
        rpcClient.sendRequest<unknown>(method, params),
        window.App.launcher.getScriptsMetadata().catch(() => ({})),
      ])
      const subscribedNames = new Set(Object.keys(scriptsMetadata ?? {}))
      const nextScripts = normalizeScripts(result, subscribedNames)
      setScripts(nextScripts)
      if (selectedName && !nextScripts.some((item) => item.name === selectedName)) {
        setSelectedName(null)
      }
    } catch {
      if (silent) {
        // 静默刷新失败时保留当前列表，不打断用户操作
        return
      }
      setScripts([])
      setSelectedName(null)
      setError("读取脚本列表失败，请稍后重试。")
      toast.error("读取脚本列表失败")
    } finally {
      if (!silent) setLoading(false)
    }
  }

  const loadScriptsRef = useRef(loadScripts)
  loadScriptsRef.current = loadScripts

  useEffect(() => {
    setActiveEditor(null)
  }, [mode])

  useEffect(() => {
    void loadScripts()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, nameFilter, targetFilter, typeFilter, countFilter, showDefault])

  // 脚本目录文件变化（watchdog）或手动刷新时，后端会广播 event.scripts.changed，这里静默刷新列表
  useEffect(() => {
    const offNotification = rpcClient.on("notification", (notification) => {
      if (notification.method !== "event.scripts.changed") return
      void loadScriptsRef.current({ silent: true })
    })
    return () => {
      offNotification()
    }
  }, [rpcClient])

  useEffect(() => {
    const offNotification = rpcClient.on("notification", (notification) => {
      if (notification.method !== "event.run.status") return
      const params =
        notification.params && typeof notification.params === "object"
          ? (notification.params as Record<string, unknown>)
          : undefined
      const source = typeof params?.source === "string" ? params.source : ""
      if (source !== "task") return
      const toolIdValue = typeof params?.tool_id === "string" ? params.tool_id : ""
      const isRunTask = toolIdValue === runToolId
      const isRecordTask = toolIdValue === recordToolId
      if (toolIdValue && !isRunTask && !isRecordTask) return
      const phase = typeof params?.phase === "string" ? params.phase : ""
      if (phase === "started") {
        const taskId = typeof params?.task_id === "string" ? params.task_id : null
        if (taskId) setRunningTaskId(taskId)
        setRunningAction(isRecordTask ? "record" : "run")
        setIsStopping(false)
        setIsRunning(true)
      } else if (phase === "stopping") {
        setIsStopping(true)
      } else if (phase === "completed" || phase === "cancelled" || phase === "error") {
        setRunningTaskId(null)
        setRunningAction(null)
        setRunningScriptName(null)
        setIsStopping(false)
        setIsRunning(false)
      }
    })
    return () => {
      offNotification()
    }
  }, [recordToolId, rpcClient, runToolId])

  const handleReset = () => {
    setNameFilter("")
    setTargetFilter("")
    setTypeFilter("不限")
    setCountFilter("")
    setShowDefault(false)
  }

  const handleDelete = (targetName?: string | null) => {
    const name = targetName ?? selectedName
    if (!name) {
      toast.warning("请先选择一条记录")
      return
    }
    void (async () => {
      try {
        const scriptsMetadata = await window.App.launcher.getScriptsMetadata()
        const metadata = scriptsMetadata?.[name]
        setDeleteTarget({
          name,
          subscribedScriptId: typeof metadata?.scriptId === "number" ? metadata.scriptId : null,
        })
      } catch {
        setDeleteTarget({ name, subscribedScriptId: null })
      }
    })()
  }

  const handleOpenShare = (item: ScriptRow) => {
    if (item.source !== "local") {
      toast.warning("仅支持分享本地脚本，如需修改后分享请先另存为本地副本")
      return
    }
    setShareTarget(item)
    setShareDescription("")
  }

  const handleConfirmShare = async () => {
    if (!shareTarget) return
    if (rpcState !== "open") {
      toast.error("奇想盒后端未就绪，暂无法读取脚本内容")
      return
    }
    setSharing(true)
    try {
      const loaded = await rpcClient.sendRequest<LoadedScriptResult<unknown>>(
        "script.get",
        {
          name: shareTarget.name,
          category: mode,
        },
      )
      const content = JSON.stringify(loaded.data, null, 2)
      const res = await apiClient.uploadScript({
        filename: `${shareTarget.name}.json`,
        content,
        description: shareDescription.trim(),
      })
      toast.success(res?.message || "上传成功，等待审核")
      setShareTarget(null)
      setShareDescription("")
    } catch (err) {
      const msg = extractErrorMessage(err, "上传失败，请稍后重试")
      if (msg.includes("401") || msg.includes("登录")) {
        toast.error("请先登录后再分享脚本")
      } else {
        toast.error(msg)
      }
    } finally {
      setSharing(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      if (deleteTarget.subscribedScriptId != null) {
        await apiClient.subscribeScript({
          script_id: deleteTarget.subscribedScriptId,
          subscribe: false,
        })
      }
      await rpcClient.sendRequest("script.delete", {
        name: deleteTarget.name,
        category: mode,
      })
      toast.success(
        deleteTarget.subscribedScriptId != null
          ? "已取消订阅并删除本地脚本"
          : "删除成功",
      )
      setDeleteTarget(null)
      void loadScripts()
    } catch (err) {
      const msg = err instanceof Error ? err.message : ""
      if (msg.includes("401")) {
        toast.error("请先登录后再取消订阅")
      } else {
        toast.error("删除失败，请稍后重试")
      }
    } finally {
      setDeleting(false)
    }
  }

  const handleStart = async (targetName?: string | null) => {
    const name = targetName ?? selectedName
    if (!name) {
      toast.warning("请先选择一条记录")
      return
    }
    if (rpcState !== "open" || !sessionId) {
      toast.error("奇想盒后端异常，暂无法启动任务。")
      return
    }
    setSelectedName(name)
    try {
      const result = await rpcClient.sendRequest<{ task_id?: string }>("task.run", {
        session_id: sessionId,
        tool_id: runToolId,
        input:
          mode === "path"
            ? { path_name: name }
            : { macro_name: name },
      })
      const taskId = typeof result?.task_id === "string" ? result.task_id : null
      if (taskId) setRunningTaskId(taskId)
      setRunningAction("run")
      setRunningScriptName(name)
      setIsStopping(false)
      setIsRunning(true)
      toast.success("任务已启动")
    } catch {
      toast.error("启动失败，请稍后重试")
    }
  }

  const handleRecord = async () => {
    if (!recordToolId) return
    if (rpcState !== "open" || !sessionId) {
      toast.error("奇想盒后端异常，暂无法启动任务。")
      return
    }
    try {
      const result = await rpcClient.sendRequest<{ task_id?: string }>("task.run", {
        session_id: sessionId,
        tool_id: recordToolId,
        input: {},
      })
      const taskId = typeof result?.task_id === "string" ? result.task_id : null
      if (taskId) setRunningTaskId(taskId)
      setRunningAction("record")
      setIsStopping(false)
      setIsRunning(true)
      toast.success("任务已启动")
    } catch {
      toast.error("启动失败，请稍后重试")
    }
  }

  const handleStop = async () => {
    if (!runningTaskId) return
    try {
      setIsStopping(true)
      await rpcClient.sendRequest("task.stop", { task_id: runningTaskId })
    } catch {
      setIsStopping(false)
      toast.error("停止失败，请稍后重试")
    }
  }

  const checkSubscribedMetadata = async (name: string): Promise<boolean> => {
    try {
      const metadata = await window.App.launcher.getScriptsMetadata()
      return Boolean(metadata?.[name])
    } catch {
      return false
    }
  }

  const handleOpenPathEditor = async (targetName?: string | null) => {
    if (!targetName) {
      setActiveEditor({
        kind: "path",
        initialData: null,
        originalName: null,
        isSubscribedOrDefault: false,
      })
      return
    }
    if (rpcState !== "open") {
      toast.error("奇想盒后端未就绪，暂无法加载路线")
      return
    }
    setOpeningEditor(true)
    try {
      const [loaded, isSubscribedMeta] = await Promise.all([
        rpcClient.sendRequest<LoadedScriptResult<PathRecord>>("script.get", {
          name: targetName,
          category: "path",
        }),
        checkSubscribedMetadata(targetName),
      ])
      setActiveEditor({
        kind: "path",
        initialData: loaded.data,
        originalName: targetName,
        isSubscribedOrDefault:
          loaded.is_default || loaded.is_subscribed_file || isSubscribedMeta,
      })
    } catch (err) {
      toast.error(extractErrorMessage(err, "加载路线失败"))
    } finally {
      setOpeningEditor(false)
    }
  }

  const handleOpenMacroEditor = async (targetName?: string | null) => {
    if (!targetName) {
      setActiveEditor({
        kind: "macro",
        initialData: null,
        originalName: null,
        isSubscribedOrDefault: false,
      })
      return
    }
    if (rpcState !== "open") {
      toast.error("奇想盒后端未就绪，暂无法加载宏")
      return
    }
    setOpeningEditor(true)
    try {
      const [loaded, isSubscribedMeta] = await Promise.all([
        rpcClient.sendRequest<LoadedScriptResult<MacroRecord>>("script.get", {
          name: targetName,
          category: "macro",
        }),
        checkSubscribedMetadata(targetName),
      ])
      setActiveEditor({
        kind: "macro",
        initialData: loaded.data,
        originalName: targetName,
        isSubscribedOrDefault:
          loaded.is_default || loaded.is_subscribed_file || isSubscribedMeta,
      })
    } catch (err) {
      toast.error(extractErrorMessage(err, "加载宏失败"))
    } finally {
      setOpeningEditor(false)
    }
  }

  const handleOpenMusicEditor = () => {
    setActiveEditor({ kind: "music" })
  }

  const handleEditorSaved = (savedName: string) => {
    setSelectedName(savedName)
    void loadScripts({ silent: true })
  }

  const columns = useMemo(() => {
    if (mode === "path") {
      return [
        { key: "name", label: "路线名", className: "w-auto" },
        { key: "type", label: "类型", className: "w-[56px]" },
        { key: "target", label: "目标", className: "w-[96px]" },
        { key: "count", label: "数量", className: "w-[68px]" },
        { key: "region", label: "区域", className: "w-[88px]" },
      ] as const
    }
    return [
      { key: "name", label: mode === "music" ? "乐谱名称" : "宏名称", className: "w-auto" },
    ] as const
  }, [mode])

  if (activeEditor) {
    return (
      <div className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden">
        {activeEditor.kind === "path" ? (
          <PathEditor
            rpcClient={rpcClient}
            initialData={activeEditor.initialData}
            originalName={activeEditor.originalName}
            isSubscribedOrDefault={activeEditor.isSubscribedOrDefault}
            onBack={() => setActiveEditor(null)}
            onSaved={handleEditorSaved}
          />
        ) : activeEditor.kind === "macro" ? (
          <MacroEditor
            rpcClient={rpcClient}
            initialData={activeEditor.initialData}
            originalName={activeEditor.originalName}
            isSubscribedOrDefault={activeEditor.isSubscribedOrDefault}
            onBack={() => setActiveEditor(null)}
            onSaved={handleEditorSaved}
          />
        ) : (
          <MusicEditor
            rpcClient={rpcClient}
            onBack={() => setActiveEditor(null)}
            onSaved={handleEditorSaved}
          />
        )}
      </div>
    )
  }

  return (
    <ScrollCenterLayout
      scrollOuter={false}
      innerClassName="flex flex-1 flex-col min-h-0 max-w-none gap-4 px-5 py-5 lg:px-8 lg:py-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-800 dark:text-slate-100">
            {titleMap[mode]}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mode === "macro" ? (
            <Button
              variant="outline"
              className="rounded-xl"
              disabled={openingEditor}
              onClick={() => void handleOpenMacroEditor(null)}
            >
              新建宏
            </Button>
          ) : null}
          {mode === "music" ? (
            <Button
              variant="outline"
              className="rounded-xl"
              onClick={handleOpenMusicEditor}
            >
              制作乐谱
            </Button>
          ) : null}
          {recordToolId && mode !== "music" ? (
            <Button
              variant="outline"
              className="rounded-xl"
              onClick={runningTaskId && runningAction === "record" ? handleStop : handleRecord}
              disabled={
                rpcState !== "open"
                || !sessionId
                || (runningTaskId
                  ? runningAction !== "record" || isStopping
                  : isRunning)
              }
            >
              {runningTaskId && runningAction === "record"
                ? (isStopping ? "结束中..." : "停止录制")
                : recordLabelMap[mode]}
            </Button>
          ) : null}
          <Button variant="outline" className="rounded-xl" onClick={handleReset}>
            重置筛选
          </Button>
          {runningTaskId && runningAction === "run" ? (
            <Button
              className="rounded-xl bg-rose-500 text-white shadow-sm transition hover:bg-rose-600"
              onClick={handleStop}
              disabled={rpcState !== "open" || !sessionId || isStopping}
            >
              <Square className="h-3.5 w-3.5" />
              {isStopping ? "结束中..." : "停止任务"}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1.5">
            <span className="text-xs text-slate-500">按名称筛选</span>
            <Input
              value={nameFilter}
              onChange={(event) => setNameFilter(event.target.value)}
              placeholder={namePlaceholderMap[mode]}
            />
          </div>
          {mode === "path" ? (
            <>
              <div className="space-y-1.5">
                <span className="text-xs text-slate-500">按素材名筛选</span>
                <Input
                  value={targetFilter}
                  onChange={(event) => setTargetFilter(event.target.value)}
                  placeholder="输入素材名"
                />
              </div>
              <div className="space-y-1.5">
                <span className="text-xs text-slate-500">路线类型筛选</span>
                <Combobox
                  items={PATH_TYPES}
                  value={PATH_TYPES.includes(typeFilter) ? typeFilter : null}
                  inputValue={typeFilter}
                  onValueChange={(next) => next && setTypeFilter(next)}
                  onInputValueChange={setTypeFilter}
                >
                  <ComboboxInput className="w-full" placeholder="选择路线类型"/>
                  <ComboboxContent>
                    <ComboboxList>
                      {(option, index) => (
                        <ComboboxItem
                          key={`${option}-${index}`}
                          value={option}
                        >
                          {option}
                        </ComboboxItem>
                      )}
                    </ComboboxList>
                    <ComboboxEmpty>没有匹配项</ComboboxEmpty>
                  </ComboboxContent>
                </Combobox>
              </div>
              <div className="space-y-1.5">
                <span className="text-xs text-slate-500">数量筛选</span>
                <Input
                  type="number"
                  min={0}
                  value={countFilter}
                  onChange={(event) => setCountFilter(event.target.value)}
                  placeholder="不限"
                />
              </div>
            </>
          ) : null}
        </div>
        {showDefaultToggle ? (
          <label className="flex items-center gap-2 text-xs text-slate-500">
            <Checkbox
              checked={showDefault}
              onCheckedChange={(checked) => setShowDefault(Boolean(checked))}
              className="data-[state=checked]:bg-pink-400 data-[state=checked]:border-pink-400 data-[state=checked]:text-white"
            />
            {showDefaultLabelMap[mode === "path" ? "path" : "macro"]}
          </label>
        ) : null}
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-slate-400">
            <Spinner className="size-4" />
            正在读取脚本列表...
          </div>
        ) : scripts.length === 0 ? (
          <div className="text-sm text-slate-400">
            {error || "暂无符合条件的脚本"}
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-pink-200/60 dark:border-pink-800/50">
            <table
              data-slot="table"
              className={cn(
                "w-full table-fixed caption-bottom text-sm",
                mode === "path" ? "min-w-[660px]" : "min-w-[420px]",
              )}
            >
              <TableHeader className="sticky top-0 z-10 [&_th]:bg-pink-50 dark:[&_th]:bg-pink-950">
                <TableRow>
                  {columns.map((column) => (
                    <TableHead key={column.key} className={column.className}>
                      {column.label}
                    </TableHead>
                  ))}
                  <TableHead
                    className={cn(
                      "whitespace-nowrap text-right",
                      mode === "music" ? "w-[192px]" : "w-[252px]",
                    )}
                  >
                    操作
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {scripts.map((item) => {
                  const isSelected = item.name === selectedName
                  const regionText = item.region || item.map || "-"
                  const canShare = item.source === "local"
                  const isThisRowRunning = Boolean(
                    runningTaskId && runningAction === "run" && runningScriptName === item.name,
                  )
                  const runDisabled = isThisRowRunning
                    ? rpcState !== "open" || !sessionId || isStopping
                    : rpcState !== "open" || !sessionId || isRunning || Boolean(runningTaskId)
                  return (
                    <TableRow
                      key={item.name}
                      data-state={isSelected ? "selected" : undefined}
                      className="cursor-pointer"
                      onClick={() => setSelectedName(item.name)}
                      onDoubleClick={() => {
                        if (mode === "path") {
                          void handleOpenPathEditor(item.name)
                        } else if (mode === "macro") {
                          void handleOpenMacroEditor(item.name)
                        }
                      }}
                    >
                      <TableCell className="min-w-0 font-medium">
                        <div className="flex min-w-0 items-center gap-2">
                          <ScriptSourceBadge source={item.source} />
                          <span className="min-w-0 flex-1 truncate" title={item.name}>
                            {item.name}
                          </span>
                        </div>
                      </TableCell>
                      {mode === "path" ? (
                        <>
                          <TableCell className="truncate" title={item.type || undefined}>
                            {item.type || "-"}
                          </TableCell>
                          <TableCell className="truncate" title={item.target || undefined}>
                            {item.target || "-"}
                          </TableCell>
                          <TableCell
                            className="truncate"
                            title={item.count != null ? String(item.count) : undefined}
                          >
                            {item.count ?? "-"}
                          </TableCell>
                          <TableCell className="truncate" title={regionText}>
                            {regionText}
                          </TableCell>
                        </>
                      ) : null}
                      <TableCell className="whitespace-nowrap text-right">
                        <div className="inline-flex items-center justify-end gap-0.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            disabled={runDisabled}
                            onClick={(event) => {
                              event.stopPropagation()
                              if (isThisRowRunning) {
                                void handleStop()
                              } else {
                                void handleStart(item.name)
                              }
                            }}
                            className={cn(
                              "h-7 gap-1 px-1.5 has-[>svg]:px-1.5 text-xs",
                              isThisRowRunning
                                ? "bg-rose-50 text-rose-600 hover:bg-rose-100 hover:text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                                : "text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700 disabled:text-slate-300 dark:text-emerald-400 dark:hover:bg-emerald-500/15 dark:disabled:text-slate-600",
                            )}
                          >
                            {isThisRowRunning ? (
                              <>
                                <Square className="size-3" />
                                {isStopping ? "结束中" : "停止"}
                              </>
                            ) : (
                              <>
                                <Play className="size-3.5" />
                                运行
                              </>
                            )}
                          </Button>
                          {mode !== "music" ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              disabled={openingEditor}
                              onClick={(event) => {
                                event.stopPropagation()
                                if (mode === "path") {
                                  void handleOpenPathEditor(item.name)
                                } else {
                                  void handleOpenMacroEditor(item.name)
                                }
                              }}
                              className="h-7 gap-1 px-1.5 has-[>svg]:px-1.5 text-xs text-slate-600 hover:bg-pink-50 hover:text-pink-600 dark:text-slate-300 dark:hover:bg-pink-500/15 dark:hover:text-pink-300"
                            >
                              <Edit3 className="size-3.5" />
                              编辑
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            disabled={!canShare}
                            title={
                              canShare
                                ? "上传分享到云端脚本库"
                                : "云端/内置脚本不可直接分享，请另存为本地副本后再分享"
                            }
                            onClick={(event) => {
                              event.stopPropagation()
                              handleOpenShare(item)
                            }}
                            className="h-7 gap-1 px-1.5 has-[>svg]:px-1.5 text-xs text-sky-600 hover:bg-sky-50 hover:text-sky-700 disabled:text-slate-300 dark:text-sky-400 dark:hover:bg-sky-500/15 dark:disabled:text-slate-600"
                          >
                            <Share2 className="size-3.5" />
                            分享
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            onClick={(event) => {
                              event.stopPropagation()
                              handleDelete(item.name)
                            }}
                            className="h-7 gap-1 px-1.5 has-[>svg]:px-1.5 text-xs text-rose-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15"
                          >
                            <Trash2 className="size-3.5" />
                            删除
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </table>
          </div>
        )}
      </div>
      {/* 分享脚本到云端弹窗 */}
      <Dialog
        open={!!shareTarget}
        onOpenChange={(open) => {
          if (!open && !sharing) setShareTarget(null)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>分享脚本到云端</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-1">
            <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/70">
              <Badge variant="outline" className="shrink-0 text-xs font-normal">
                {mode === "path" ? "路线" : mode === "macro" ? "宏" : "乐谱"}
              </Badge>
              <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                {shareTarget?.name}
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>脚本描述（选填）</span>
                <span>{shareDescription.length}/2000</span>
              </div>
              <Textarea
                value={shareDescription}
                onChange={(event) => setShareDescription(event.target.value)}
                maxLength={2000}
                rows={4}
                placeholder="请输入脚本的详细描述信息（如路线说明、所需能力/套装、注意事项等）"
              />
            </div>

            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              提示：如需更新之前上传的脚本，保持脚本名称与旧脚本一致即可。新脚本会自动替换旧脚本，订阅过该脚本的用户将自动更新。
            </p>
          </div>
          <DialogFooter showCloseButton={false}>
            <Button
              variant="outline"
              onClick={() => setShareTarget(null)}
              disabled={sharing}
            >
              取消
            </Button>
            <Button
              onClick={() => void handleConfirmShare()}
              disabled={sharing}
              className="bg-pink-500 text-white hover:bg-pink-600"
            >
              {sharing ? "上传中..." : "确认上传"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{deleteLabelMap[mode]}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {deleteTarget?.subscribedScriptId != null
              ? `「${deleteTarget.name}」已订阅，确认后将同时取消订阅并删除本地脚本。`
              : `确认要删除「${deleteTarget?.name ?? ""}」吗？该操作无法撤销。`}
          </p>
          <DialogFooter showCloseButton={false}>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              取消
            </Button>
            <Button variant="destructive" onClick={handleConfirmDelete} disabled={deleting}>
              {deleting ? "删除中..." : "确认删除"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </ScrollCenterLayout>
  )
}
