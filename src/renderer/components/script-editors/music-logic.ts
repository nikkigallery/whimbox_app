import type { Midi, Track } from "@tonejs/midi"

import type { MacroStep } from "./shared"

const BASE_OCTAVE = 4
const ALLOWED_OCTAVE_RANGE = { low: 3, high: 5 }

export type ProcessedMusicNote = {
  time: number
  duration: number
  midi: number
  adjustedMidi: number
  jianpu: string
  jianpuDisplay: string
  inRange: boolean
  bar: number
  beat: number
  beatOffset: number
}

export type PianoRollPitchLabel = {
  midi: number
  name: string
  isWhiteKey: boolean
}

export type PianoRollBeatLine = {
  x: number
  beat: number
  isBarLine: boolean
  barNumber: number
}

export type PianoRollBarMarker = {
  x: number
  barNumber: number
}

export type PianoRollNoteBlock = {
  midi: number
  adjustedMidi: number
  time: number
  duration: number
  velocity: number
  left: number
  top: number
  width: number
  height: number
  inRange: boolean
  isSharp: boolean
  jianpuName: string
}

export type PianoRollData = {
  noteBlocks: PianoRollNoteBlock[]
  pitchLabels: PianoRollPitchLabel[]
  beatLines: PianoRollBeatLine[]
  barMarkers: PianoRollBarMarker[]
  containerWidth: number
  containerHeight: number
  pixelsPerSecond: number
  pitchHeight: number
  minPitch: number
  maxPitch: number
  totalBeats: number
  beatsPerBar: number
}

export function isDrumTrack(track: Track): boolean {
  const raw = track as Track & { percussion?: boolean }
  if (raw.percussion === true) return true
  if (track.instrument?.percussion === true) return true
  if (typeof track.channel === "number" && track.channel === 9) return true
  return false
}

export function pickMelodyTrackIndex(midi: Midi): number {
  const candidates = midi.tracks
    .map((track, index) => {
      const avgPitch = track.notes.length
        ? track.notes.reduce((sum, note) => sum + note.midi, 0) /
          track.notes.length
        : 0
      return {
        index,
        notesCount: track.notes.length,
        avgPitch,
        isDrum: isDrumTrack(track),
      }
    })
    .filter((item) => item.notesCount > 0 && !item.isDrum)
    .sort((a, b) => {
      if (b.notesCount !== a.notesCount) return b.notesCount - a.notesCount
      return b.avgPitch - a.avgPitch
    })

  return candidates[0]?.index ?? 0
}

export function convertToJianpuWithSharp(
  midiNote: number,
  offset = 0
): {
  jianpu: string
  jianpuDisplay: string
  inRange: boolean
  adjustedMidi: number
} {
  const adjustedMidi = midiNote + offset * 12
  const pitchClass = ((adjustedMidi % 12) + 12) % 12
  const octave = Math.floor(adjustedMidi / 12) - 1

  const baseMap: Record<number, string> = {
    0: "1",
    1: "#1",
    2: "2",
    3: "#2",
    4: "3",
    5: "4",
    6: "#4",
    7: "5",
    8: "#5",
    9: "6",
    10: "#6",
    11: "7",
  }

  const base = baseMap[pitchClass] ?? "1"
  const octaveMarker = octave - BASE_OCTAVE
  const marker =
    octaveMarker > 0
      ? "'".repeat(octaveMarker)
      : octaveMarker < 0
        ? ",".repeat(Math.abs(octaveMarker))
        : ""
  const jianpu = `${base}${marker}`
  const inRange =
    octave >= ALLOWED_OCTAVE_RANGE.low && octave <= ALLOWED_OCTAVE_RANGE.high
  const jianpuDisplay = inRange ? jianpu : `${jianpu}!`

  return { jianpu, jianpuDisplay, inRange, adjustedMidi }
}

export function processTrackForExport(
  track: Track,
  header: Midi["header"],
  octaveOffset: number
): { notes: ProcessedMusicNote[] } {
  const ppq = header?.ppq || 480
  const signature = header?.timeSignatures?.[0]?.timeSignature || [4, 4]
  const beatsPerBar = signature[0] || 4
  const ticksPerBeat = ppq * (4 / (signature[1] || 4))

  const notes: ProcessedMusicNote[] = track.notes.map((note) => {
    const jianpuInfo = convertToJianpuWithSharp(note.midi, octaveOffset)
    const beatIndex = note.ticks / ticksPerBeat
    const barIndex = Math.floor(beatIndex / beatsPerBar)
    const beatInBar = beatIndex - barIndex * beatsPerBar
    const beat = Math.floor(beatInBar) + 1
    const beatOffset = +Number(beatInBar - Math.floor(beatInBar)).toFixed(2)

    return {
      time: +note.time.toFixed(4),
      duration: +note.duration.toFixed(4),
      midi: note.midi,
      adjustedMidi: jianpuInfo.adjustedMidi,
      jianpu: jianpuInfo.jianpu,
      jianpuDisplay: jianpuInfo.jianpuDisplay,
      inRange: jianpuInfo.inRange,
      bar: barIndex + 1,
      beat,
      beatOffset,
    }
  })

  return { notes }
}

export function convertNotesToMacroSteps(
  notes: ProcessedMusicNote[]
): MacroStep[] {
  const naturalPitches: number[] = []
  for (let octave = 5; octave >= 3; octave--) {
    const pitchesInOctave = [0, 2, 4, 5, 7, 9, 11]
    for (const pitchClass of pitchesInOctave) {
      naturalPitches.push((octave + 1) * 12 + pitchClass)
    }
  }

  const keyMapping = "qwertyuasdfghjzxcvbnm".split("")
  const midiToKey = new Map<number, string>()

  naturalPitches.forEach((midi, index) => {
    midiToKey.set(midi, keyMapping[index])
    if (midi > naturalPitches[naturalPitches.length - 1]) {
      const nextMidi = midi + 1
      if (!naturalPitches.includes(nextMidi)) {
        midiToKey.set(nextMidi, keyMapping[index])
      }
    }
  })

  const getKey = (adjustedMidi: number): string => {
    const found = midiToKey.get(adjustedMidi)
    if (found) return found
    if (adjustedMidi < naturalPitches[naturalPitches.length - 1]) {
      return keyMapping[keyMapping.length - 1]
    }
    return keyMapping[0]
  }

  const sortedNotes = [...notes].sort((a, b) => a.time - b.time)
  const minRepeatGap = 0.03
  const minHoldTime = 0.03

  type KeyEvent = {
    time: number
    type: "press" | "release"
    key: string
    midi: number
  }

  const lastEventByKey = new Map<
    string,
    { pressTime: number; releaseEvent: KeyEvent }
  >()
  const events: KeyEvent[] = []

  for (const note of sortedNotes) {
    const key = getKey(note.adjustedMidi || note.midi)
    const pressTime = note.time

    events.push({
      time: pressTime,
      type: "press",
      key,
      midi: note.midi,
    })

    const releaseEvent: KeyEvent = {
      time: pressTime + note.duration,
      type: "release",
      key,
      midi: note.midi,
    }

    const lastEvent = lastEventByKey.get(key)
    if (lastEvent) {
      const latestAllowedRelease = pressTime - minRepeatGap
      const earliestAllowedRelease = lastEvent.pressTime + minHoldTime
      if (lastEvent.releaseEvent.time > latestAllowedRelease) {
        lastEvent.releaseEvent.time =
          latestAllowedRelease >= earliestAllowedRelease
            ? latestAllowedRelease
            : Math.max(lastEvent.pressTime, latestAllowedRelease)
      }
    }

    lastEventByKey.set(key, {
      pressTime,
      releaseEvent,
    })
    events.push(releaseEvent)
  }

  events.sort((a, b) => {
    if (Math.abs(a.time - b.time) < 0.0001) {
      if (a.type === "release" && b.type === "press") return -1
      if (a.type === "press" && b.type === "release") return 1
      return 0
    }
    return a.time - b.time
  })

  const steps: MacroStep[] = []
  let currentTime = 0

  for (const event of events) {
    const waitTime = event.time - currentTime
    if (waitTime > 0.001) {
      steps.push({
        type: "gap",
        duration: +waitTime.toFixed(4),
      })
    }
    steps.push({
      type: "keyboard",
      key: event.key,
      action: event.type,
    })
    currentTime = event.time
  }

  return steps
}

export function buildPianoRollData(
  track: Track,
  tempo: number,
  beatsPerBar: number,
  octaveOffset: number
): PianoRollData | null {
  const notes = track.notes || []
  if (notes.length === 0) return null

  const naturalPitches: number[] = []
  for (let octave = 5; octave >= 3; octave--) {
    const pitchesInOctave = [11, 9, 7, 5, 4, 2, 0]
    for (const pitchClass of pitchesInOctave) {
      naturalPitches.push((octave + 1) * 12 + pitchClass)
    }
  }

  const minPitch = naturalPitches[naturalPitches.length - 1]
  const maxPitch = naturalPitches[0]

  const maxTime = Math.max(...notes.map((n) => n.time + n.duration))
  const beatSeconds = 60 / (tempo || 120)
  const totalBeats = Math.ceil(maxTime / beatSeconds)

  const pixelsPerSecond = 80
  const pitchHeight = 24
  const containerWidth = maxTime * pixelsPerSecond + 100
  const containerHeight = naturalPitches.length * pitchHeight

  const pitchLabels: PianoRollPitchLabel[] = naturalPitches.map((midi) => {
    const jianpuInfo = convertToJianpuWithSharp(midi, 0)
    return {
      midi,
      name: jianpuInfo.jianpuDisplay,
      isWhiteKey: true,
    }
  })

  const midiToRowIndex = new Map<number, number>()
  naturalPitches.forEach((naturalMidi, index) => {
    midiToRowIndex.set(naturalMidi, index)
    if (naturalMidi < maxPitch) {
      const nextMidi = naturalMidi + 1
      if (!naturalPitches.includes(nextMidi)) {
        midiToRowIndex.set(nextMidi, index)
      }
    }
  })

  const beatLines: PianoRollBeatLine[] = []
  for (let beat = 0; beat <= totalBeats; beat++) {
    const x = beat * beatSeconds * pixelsPerSecond
    const isBarLine = beat % beatsPerBar === 0
    const barNumber = Math.floor(beat / beatsPerBar) + 1
    beatLines.push({ x, beat, isBarLine, barNumber })
  }

  const barMarkers: PianoRollBarMarker[] = []
  const totalBars = Math.ceil(totalBeats / beatsPerBar)
  for (let bar = 0; bar < totalBars; bar++) {
    const x = bar * beatsPerBar * beatSeconds * pixelsPerSecond
    barMarkers.push({ x, barNumber: bar + 1 })
  }

  const noteBlocks: PianoRollNoteBlock[] = notes.map((note) => {
    const adjustedMidi = note.midi + octaveOffset * 12
    const inRange = adjustedMidi >= minPitch && adjustedMidi <= maxPitch

    let rowIndex = midiToRowIndex.get(adjustedMidi)
    if (rowIndex === undefined) {
      rowIndex = adjustedMidi < minPitch ? naturalPitches.length - 1 : 0
    }

    const pitchClass = ((adjustedMidi % 12) + 12) % 12
    const isSharp = [1, 3, 6, 8, 10].includes(pitchClass)
    const jianpuInfo = convertToJianpuWithSharp(note.midi, octaveOffset)

    return {
      midi: note.midi,
      adjustedMidi,
      time: note.time,
      duration: note.duration,
      velocity: note.velocity,
      left: note.time * pixelsPerSecond,
      top: rowIndex * pitchHeight,
      width: Math.max(note.duration * pixelsPerSecond, 4),
      height: pitchHeight - 2,
      inRange,
      isSharp,
      jianpuName: jianpuInfo.jianpuDisplay,
    }
  })

  return {
    noteBlocks,
    pitchLabels,
    beatLines,
    barMarkers,
    containerWidth,
    containerHeight,
    pixelsPerSecond,
    pitchHeight,
    minPitch,
    maxPitch,
    totalBeats,
    beatsPerBar,
  }
}
