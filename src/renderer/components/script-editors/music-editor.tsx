import { Midi } from "@tonejs/midi"
import { ArrowLeft, Download, Music, Save, Upload } from "lucide-react"
import { useMemo, useRef, useState } from "react"
import { toast } from "sonner"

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
  buildPianoRollData,
  convertNotesToMacroSteps,
  pickMelodyTrackIndex,
  processTrackForExport,
} from "./music-logic"
import {
  type MacroRecord,
  type ScriptSaveResult,
  downloadJsonFile,
  extractErrorMessage,
  getCurrentTimeString,
} from "./shared"

type MusicEditorProps = {
  rpcClient: IpcRpcClient
  onBack: () => void
  onSaved?: (savedName: string) => void
}

export function MusicEditor({
  rpcClient,
  onBack,
  onSaved,
}: MusicEditorProps) {
  const [fileName, setFileName] = useState("")
  const [scoreName, setScoreName] = useState("")
  const [midiData, setMidiData] = useState<Midi | null>(null)
  const [selectedTrackIndex, setSelectedTrackIndex] = useState<number | null>(
    null
  )
  const [octaveOffset, setOctaveOffset] = useState<number>(0)
  const [saving, setSaving] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [overwriteConfirm, setOverwriteConfirm] = useState<{
    name: string
    payload: MacroRecord
  } | null>(null)

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const parseMidiFile = async (file: File) => {
    try {
      const arrayBuffer = await file.arrayBuffer()
      const midi = new Midi(arrayBuffer)
      if (!midi.tracks || midi.tracks.length === 0) {
        toast.error("未找到可解析的轨道")
        return
      }
      setMidiData(midi)
      setFileName(file.name || "")
      setScoreName(file.name.replace(/\.(mid|midi)$/i, "").slice(0, 30) || "")
      setSelectedTrackIndex(pickMelodyTrackIndex(midi))
      setOctaveOffset(0)
      toast.success("MIDI解析成功")
    } catch {
      setMidiData(null)
      setSelectedTrackIndex(null)
      toast.error("MIDI解析失败，请确认文件格式")
    }
  }

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    void parseMidiFile(file)
  }

  const handleDrop = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault()
    setDragOver(false)
    const file = event.dataTransfer.files?.[0]
    if (!file) return
    if (!/\.(mid|midi)$/i.test(file.name)) {
      toast.warning("请拖入 .mid 或 .midi 文件")
      return
    }
    void parseMidiFile(file)
  }

  const midiInfo = useMemo(() => {
    if (!midiData) return null
    const tempo = midiData.header?.tempos?.[0]?.bpm || 120
    const signature = midiData.header?.timeSignatures?.[0]?.timeSignature || [
      4, 4,
    ]
    return {
      duration: midiData.duration || 0,
      ppq: midiData.header?.ppq || 480,
      tempo,
      timeSignature: `${signature[0]}/${signature[1]}`,
      beatsPerBar: signature[0] || 4,
      trackCount: midiData.tracks.length,
    }
  }, [midiData])

  const trackOptions = useMemo(() => {
    if (!midiData) return []
    return midiData.tracks.map((track, index) => {
      const name = track.name || `轨道${index + 1}`
      const instrument = track.instrument?.name
        ? ` - ${track.instrument.name}`
        : ""
      return {
        label: `${name}${instrument}（${track.notes.length}音符）`,
        value: index,
      }
    })
  }, [midiData])

  const selectedTrack = useMemo(() => {
    if (!midiData || selectedTrackIndex === null) return null
    return midiData.tracks[selectedTrackIndex] ?? null
  }, [midiData, selectedTrackIndex])

  const processed = useMemo(() => {
    if (!selectedTrack || !midiData) return { notes: [] }
    return processTrackForExport(selectedTrack, midiData.header, octaveOffset)
  }, [selectedTrack, midiData, octaveOffset])

  const outOfRangeStats = useMemo(() => {
    const total = processed.notes.length
    const outOfRange = processed.notes.filter((note) => !note.inRange).length
    return { total, outOfRange, inRange: total - outOfRange }
  }, [processed.notes])

  const pianoRollConfig = useMemo(() => {
    if (!selectedTrack || !midiInfo) return null
    return buildPianoRollData(
      selectedTrack,
      midiInfo.tempo,
      midiInfo.beatsPerBar,
      octaveOffset
    )
  }, [selectedTrack, midiInfo, octaveOffset])

  const buildPayload = (): MacroRecord | null => {
    if (!midiData || !selectedTrack) {
      toast.warning("请先上传MIDI并选择轨道")
      return null
    }
    const name = scoreName.trim()
    if (!name) {
      toast.warning("请先设置乐谱名称")
      return null
    }
    const steps = convertNotesToMacroSteps(processed.notes)
    if (steps.length === 0) {
      toast.warning("当前轨道没有可转换的音符")
      return null
    }
    return {
      info: {
        name,
        type: "乐谱",
        update_time: getCurrentTimeString(),
        version: "3.0",
      },
      steps,
    }
  }

  const handleExport = () => {
    const payload = buildPayload()
    if (!payload) return
    downloadJsonFile(payload.info.name, payload)
    toast.success("乐谱JSON导出成功")
  }

  const executeSave = async (payload: MacroRecord, overwrite: boolean) => {
    setSaving(true)
    try {
      const result = await rpcClient.sendRequest<ScriptSaveResult<MacroRecord>>(
        "script.save",
        {
          category: "music",
          data: payload,
          overwrite,
        }
      )
      setOverwriteConfirm(null)
      toast.success(`乐谱已保存到本地：${result.name}`)
      onSaved?.(result.name)
    } catch (error) {
      const message = extractErrorMessage(error, "保存乐谱失败")
      if (!overwrite && message.includes("已存在同名")) {
        setOverwriteConfirm({ name: payload.info.name, payload })
      } else {
        toast.error(message)
      }
    } finally {
      setSaving(false)
    }
  }

  const handleSave = () => {
    const payload = buildPayload()
    if (!payload) return
    void executeSave(payload, false)
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <input
        ref={fileInputRef}
        type="file"
        accept=".mid,.midi"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* 顶部工具栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-pink-100/80 bg-white/95 px-4 py-3 shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
        <div className="flex items-center gap-2.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onBack}
            className="text-slate-600 hover:bg-pink-50 hover:text-pink-600 dark:text-slate-300 dark:hover:bg-pink-500/15"
          >
            <ArrowLeft className="h-4 w-4" />
            返回列表
          </Button>
          <span className="h-4 w-px bg-slate-200 dark:bg-slate-700" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            乐谱编辑器（MIDI转换）
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-4 w-4" />
            上传MIDI
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!midiData || !selectedTrack}
            onClick={handleExport}
          >
            <Download className="h-4 w-4" />
            导出JSON
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!midiData || !selectedTrack || saving}
            onClick={handleSave}
            className="bg-pink-500 text-white hover:bg-pink-600"
          >
            <Save className="h-4 w-4" />
            保存
          </Button>
        </div>
      </div>

      {/* 主内容区域 */}
      <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
        {!midiInfo ? (
          <button
            type="button"
            onDragOver={(event) => {
              event.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`flex h-72 w-full cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed transition ${
              dragOver
                ? "border-pink-400 bg-pink-50/70 dark:bg-pink-500/10"
                : "border-pink-200/80 bg-white/90 hover:border-pink-400 hover:bg-pink-50/40 dark:border-pink-500/30 dark:bg-slate-900/80"
            }`}
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-pink-50 text-pink-500 dark:bg-pink-500/15 dark:text-pink-300">
              <Music className="h-6 w-6" />
            </div>
            <div className="text-center">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                点击选择或拖拽 MIDI 文件（.mid / .midi）到此处
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                支持自动识别旋律轨道、八度校准、钢琴卷帘谱预览，并一键保存为奇想盒本地乐谱
              </p>
            </div>
          </button>
        ) : (
          <div className="flex flex-col gap-3">
            {/* 基本信息 */}
            <div className="rounded-2xl border border-pink-100/80 bg-white/95 p-4 shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
              <div className="flex flex-wrap items-center gap-3">
                <label
                  htmlFor="music-score-name"
                  className="text-sm font-medium text-slate-700 dark:text-slate-200"
                >
                  乐谱名称：
                </label>
                <div className="relative w-80 max-w-full">
                  <Input
                    id="music-score-name"
                    value={scoreName}
                    maxLength={30}
                    placeholder="请输入乐谱名称"
                    onChange={(event) => setScoreName(event.target.value)}
                    className="h-8 pr-12 text-sm"
                  />
                  <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                    {scoreName.length}/30
                  </span>
                </div>
                <span className="text-xs text-slate-400">
                  原文件名：{fileName || "-"}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm text-slate-700 sm:grid-cols-4 dark:text-slate-300">
                <div>时长：{midiInfo.duration.toFixed(2)} 秒</div>
                <div>BPM：{Math.round(midiInfo.tempo * 100) / 100}</div>
                <div>节拍：{midiInfo.timeSignature}</div>
                <div>轨道数：{midiInfo.trackCount}</div>
              </div>

              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                由于游戏只支持低八度、默认八度、高八度 21 个自然音，半音会自动转换成自然音，超出范围的音符也会转换到最接近的自然音。
              </p>
            </div>

            {/* 轨道选择 */}
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-pink-100/80 bg-white/95 px-4 py-3 shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                轨道：
              </span>
              <div className="min-w-[260px] flex-1">
                <Select
                  value={
                    selectedTrackIndex !== null
                      ? String(selectedTrackIndex)
                      : ""
                  }
                  onValueChange={(value) =>
                    setSelectedTrackIndex(Number(value))
                  }
                >
                  <SelectTrigger
                    size="sm"
                    className="w-full bg-white dark:bg-slate-900"
                  >
                    <SelectValue placeholder="请选择轨道" />
                  </SelectTrigger>
                  <SelectContent>
                    {trackOptions.map((item) => (
                      <SelectItem key={item.value} value={String(item.value)}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* 八度校准 */}
            {selectedTrack ? (
              <div className="flex flex-col gap-2.5 rounded-2xl border border-pink-100/80 bg-white/95 px-4 py-3 shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    默认八度校准：
                  </span>
                  <span className="text-xs text-slate-400">
                    调整整体音高，避免超出范围（B5-C3）
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800/80">
                    {[
                      { label: "降八度", value: -1 },
                      { label: "默认", value: 0 },
                      { label: "升八度", value: 1 },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setOctaveOffset(opt.value)}
                        className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                          octaveOffset === opt.value
                            ? "bg-pink-500 text-white shadow-xs"
                            : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <span>音符统计：</span>
                    <span className="font-medium text-emerald-600 dark:text-emerald-400">
                      范围内 {outOfRangeStats.inRange}
                    </span>
                    <span>/</span>
                    <span
                      className={
                        outOfRangeStats.outOfRange > 0
                          ? "font-medium text-rose-500"
                          : "text-slate-400"
                      }
                    >
                      超出 {outOfRangeStats.outOfRange}
                    </span>
                    <span>/</span>
                    <span>总计 {outOfRangeStats.total}</span>
                  </div>
                </div>
              </div>
            ) : null}

            {/* 钢琴卷帘谱 */}
            {pianoRollConfig ? (
              <div className="rounded-2xl border border-pink-100/80 bg-white/95 p-4 shadow-xs dark:border-pink-500/20 dark:bg-slate-900/90">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    钢琴卷帘谱
                  </span>
                  <span className="text-xs text-slate-400">
                    拖动查看 | 蓝色=自然音 | 黄色=半音转为自然音 | 红色=超出范围
                  </span>
                </div>

                <div className="flex overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
                  {/* 左侧音高标签 */}
                  <div className="w-12 shrink-0 border-r border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80">
                    <div className="h-7 border-b border-slate-200 text-center text-[11px] leading-7 text-slate-400 dark:border-slate-700">
                      小节号
                    </div>
                    {pianoRollConfig.pitchLabels.map((pitch) => (
                      <div
                        key={pitch.midi}
                        style={{ height: `${pianoRollConfig.pitchHeight}px` }}
                        className="flex items-center justify-center border-b border-slate-200/80 text-xs font-medium text-slate-600 dark:border-slate-700/80 dark:text-slate-300"
                      >
                        {pitch.name}
                      </div>
                    ))}
                  </div>

                  {/* 右侧横向滚动卷帘 */}
                  <div className="flex-1 overflow-x-auto bg-white dark:bg-slate-950">
                    <div
                      style={{ width: `${pianoRollConfig.containerWidth}px` }}
                    >
                      {/* 小节号 */}
                      <div className="relative h-7 border-b border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900">
                        {pianoRollConfig.barMarkers.map((marker) => (
                          <div
                            key={marker.barNumber}
                            style={{ left: `${marker.x}px` }}
                            className="absolute top-0 flex h-full items-center pl-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400"
                          >
                            {marker.barNumber}
                          </div>
                        ))}
                      </div>

                      {/* 网格与音符块 */}
                      <div
                        className="relative"
                        style={{
                          width: `${pianoRollConfig.containerWidth}px`,
                          height: `${pianoRollConfig.containerHeight}px`,
                        }}
                      >
                        {/* 音高横线 */}
                        <div className="pointer-events-none absolute inset-0">
                          {pianoRollConfig.pitchLabels.map((pitch) => (
                            <div
                              key={pitch.midi}
                              style={{
                                height: `${pianoRollConfig.pitchHeight}px`,
                              }}
                              className="border-b border-slate-100 dark:border-slate-800/80"
                            />
                          ))}
                        </div>

                        {/* 拍线 */}
                        <div className="pointer-events-none absolute inset-0">
                          {pianoRollConfig.beatLines.map((line) => (
                            <div
                              key={line.beat}
                              style={{ left: `${line.x}px` }}
                              className={`absolute bottom-0 top-0 ${
                                line.isBarLine
                                  ? "w-px bg-slate-300 dark:bg-slate-600"
                                  : "w-px bg-slate-100 dark:bg-slate-800/70"
                              }`}
                            />
                          ))}
                        </div>

                        {/* 音符块 */}
                        <div className="absolute inset-0">
                          {pianoRollConfig.noteBlocks.map((note, idx) => {
                            const colorClass = !note.inRange
                              ? "border-rose-600 bg-rose-500/90 text-white"
                              : note.isSharp
                                ? "border-amber-600 bg-amber-400/95 text-slate-900"
                                : "border-sky-600 bg-sky-500/90 text-white"
                            return (
                              <div
                                key={`${note.midi}-${note.time}-${idx}`}
                                style={{
                                  left: `${note.left}px`,
                                  top: `${note.top + 1}px`,
                                  width: `${note.width}px`,
                                  height: `${note.height}px`,
                                }}
                                title={`${note.jianpuName} | 时间: ${note.time.toFixed(2)}s, 时长: ${note.duration.toFixed(2)}s`}
                                className={`absolute flex items-center overflow-hidden rounded-[3px] border px-1 text-[10px] font-medium leading-none shadow-2xs ${colorClass}`}
                              >
                                <span className="truncate">
                                  {note.jianpuName}
                                </span>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : selectedTrack ? (
              <div className="rounded-2xl border border-pink-100/80 bg-white/95 p-6 text-center text-sm text-slate-400 dark:border-pink-500/20 dark:bg-slate-900/90">
                当前轨道没有音符，请尝试切换其他轨道
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* 同名覆盖确认 */}
      <Dialog
        open={overwriteConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setOverwriteConfirm(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>存在同名乐谱</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            本地已存在名为「{overwriteConfirm?.name}」的乐谱，是否覆盖保存？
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
                void executeSave(overwriteConfirm.payload, true)
              }}
            >
              覆盖保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
