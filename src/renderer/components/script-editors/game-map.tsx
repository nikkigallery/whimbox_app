import L from "leaflet"
import "leaflet/dist/leaflet.css"
import { useEffect, useRef, useState } from "react"

import type { PathPoint } from "./shared"

export type WorldConfig = {
  worldName: string
  displayName: string
  imageWidth: number
  imageHeight: number
  border: [[number, number], [number, number]]
  maxZoom: number
  minZoom: number
  scaleX: number
  scaleY: number
  offsetX: number
  offsetY: number
}

export const WORLD_CONFIGS: Record<string, WorldConfig> = {
  w01_v8: {
    worldName: "w01_v11",
    displayName: "奇迹大陆",
    imageWidth: 23552,
    imageHeight: 16384,
    border: [
      [679, 2251],
      [21368, 11932],
    ],
    maxZoom: 7,
    minZoom: 4,
    scaleX: 2 / 90,
    scaleY: 2 / 90,
    offsetX: 16799,
    offsetY: 8722,
  },
  w01_v11: {
    worldName: "w01_v11",
    displayName: "奇迹大陆",
    imageWidth: 23552,
    imageHeight: 22528,
    border: [
      [969, 2408],
      [21223, 18860],
    ],
    maxZoom: 7,
    minZoom: 4,
    scaleX: 2 / 90,
    scaleY: 2 / 90,
    offsetX: 16799,
    offsetY: 15723,
  },
  w01_v12: {
    worldName: "w01_v12",
    displayName: "奇迹大陆",
    imageWidth: 27648,
    imageHeight: 28672,
    border: [
      [4850, 4508],
      [25381, 24309],
    ],
    maxZoom: 7,
    minZoom: 4,
    scaleX: 2 / 90,
    scaleY: 2 / 90,
    offsetX: 20819,
    offsetY: 21099,
  },
  w01_v13: {
    worldName: "w01_v13",
    displayName: "奇迹大陆",
    imageWidth: 45056,
    imageHeight: 28672,
    border: [
      [4850, 4508],
      [45056, 28672],
    ],
    maxZoom: 8,
    minZoom: 4,
    scaleX: 2 / 90,
    scaleY: 2 / 90,
    offsetX: 20819,
    offsetY: 21099,
  },
  w14000000_v2: {
    worldName: "w14000000_v2",
    displayName: "星海",
    imageWidth: 5120,
    imageHeight: 4096,
    border: [
      [1485, 1162],
      [3602, 2727],
    ],
    maxZoom: 5,
    minZoom: 2,
    scaleX: 2 / 90,
    scaleY: 2 / 90,
    offsetX: 2448,
    offsetY: 1051,
  },
  w10000001_v1: {
    worldName: "w10000001_v1",
    displayName: "花焰群岛",
    imageWidth: 4096,
    imageHeight: 2048,
    border: [
      [932, 73],
      [2980, 1693],
    ],
    maxZoom: 4,
    minZoom: 2,
    scaleX: 2 / 90,
    scaleY: 2 / 90,
    offsetX: 7036,
    offsetY: -11895,
  },
  w10000002: {
    worldName: "w10000002",
    displayName: "无忧岛",
    imageWidth: 4096,
    imageHeight: 3072,
    border: [
      [1044, 614],
      [2426, 1968],
    ],
    maxZoom: 4,
    minZoom: 2,
    scaleX: 2 / 90,
    scaleY: 2 / 90,
    offsetX: 2331,
    offsetY: 424,
  },
  w10000010: {
    worldName: "w10000010",
    displayName: "丹青屿",
    imageWidth: 6144,
    imageHeight: 4096,
    border: [
      [1138, 166],
      [4179, 3563],
    ],
    maxZoom: 5,
    minZoom: 2,
    scaleX: 2 / 90,
    scaleY: 2 / 90,
    offsetX: 8944,
    offsetY: -3866,
  },
  w10000027: {
    worldName: "w10000027",
    displayName: "丹青之境",
    imageWidth: 6144,
    imageHeight: 4096,
    border: [
      [1138, 166],
      [4179, 3563],
    ],
    maxZoom: 5,
    minZoom: 2,
    scaleX: 2 / 90,
    scaleY: 2 / 90,
    offsetX: 9158,
    offsetY: -3222,
  },
  w4020034: {
    worldName: "w4020034",
    displayName: "万相境",
    imageWidth: 8192,
    imageHeight: 6144,
    border: [
      [2200, 1165],
      [5126, 3523],
    ],
    maxZoom: 5,
    minZoom: 2,
    scaleX: 2 / 90,
    scaleY: 2 / 90,
    offsetX: 1950,
    offsetY: 987,
  },
  w8000001_v1: {
    worldName: "w8000001_v1",
    displayName: "家园",
    imageWidth: 5120,
    imageHeight: 3072,
    border: [
      [1611, 885],
      [2488, 1799],
    ],
    maxZoom: 5,
    minZoom: 2,
    scaleX: 2 / 90,
    scaleY: 2 / 90,
    offsetX: 1989,
    offsetY: 1243,
  },
}

const MAP_TILE_BASE = "https://nikkigallery.vip/map"

function pixelToGame(pixelX: number, pixelY: number, config: WorldConfig) {
  return {
    x: (pixelX - config.offsetX) / config.scaleX,
    y: (pixelY - config.offsetY) / config.scaleY,
  }
}

function getGameBounds(config: WorldConfig) {
  const topLeft = pixelToGame(config.border[0][0], config.border[0][1], config)
  const bottomRight = pixelToGame(
    config.border[1][0],
    config.border[1][1],
    config
  )
  return {
    minX: topLeft.x,
    minY: topLeft.y,
    maxX: bottomRight.x,
    maxY: bottomRight.y,
  }
}

function getGameCenter(config: WorldConfig) {
  const bounds = getGameBounds(config)
  return {
    x: (bounds.minX + bounds.maxX) / 2,
    y: (bounds.minY + bounds.maxY) / 2,
  }
}

function createGameCRS(config: WorldConfig): L.CRS {
  const scaleFactor = 1 / 2 ** config.maxZoom
  return L.Util.extend({}, L.CRS.Simple, {
    transformation: new L.Transformation(
      config.scaleX * scaleFactor,
      config.offsetX * scaleFactor,
      config.scaleY * scaleFactor,
      config.offsetY * scaleFactor
    ),
  })
}

export type GameMapProps = {
  worldKey: string
  centerPosition?: { x: number; y: number } | null
  viewResetToken?: number
  routePoints: PathPoint[]
  selectedPointIndex: number
  editMode: boolean
  onAddPoint?: (coords: { x: number; y: number; worldKey: string }) => void
  onSelectPoint?: (index: number) => void
}

export function GameMap({
  worldKey,
  centerPosition,
  viewResetToken = 0,
  routePoints,
  selectedPointIndex,
  editMode,
  onAddPoint,
  onSelectPoint,
}: GameMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const routeLayerRef = useRef<L.LayerGroup | null>(null)
  const editModeRef = useRef(editMode)
  const onAddPointRef = useRef(onAddPoint)
  const onSelectPointRef = useRef(onSelectPoint)
  const worldKeyRef = useRef(worldKey)
  const [tileOfflineHint, setTileOfflineHint] = useState(false)

  editModeRef.current = editMode
  onAddPointRef.current = onAddPoint
  onSelectPointRef.current = onSelectPoint
  worldKeyRef.current = worldKey

  // 初始化 / 切换世界时重建 Leaflet 实例
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const resolvedKey = WORLD_CONFIGS[worldKey] ? worldKey : "w01_v13"
    const config = WORLD_CONFIGS[resolvedKey]
    const gameBounds = getGameBounds(config)
    const bounds: L.LatLngBoundsExpression = [
      [gameBounds.minY, gameBounds.minX],
      [gameBounds.maxY, gameBounds.maxX],
    ]

    const fallbackCenter = getGameCenter(config)
    const hasCustomCenter =
      centerPosition &&
      (centerPosition.x !== 0 || centerPosition.y !== 0)
    const initX = hasCustomCenter ? centerPosition.x : fallbackCenter.x
    const initY = hasCustomCenter ? centerPosition.y : fallbackCenter.y
    const initZoom = hasCustomCenter ? config.maxZoom : config.minZoom + 1

    const map = L.map(container, {
      crs: createGameCRS(config),
      maxBounds: bounds,
      maxBoundsViscosity: 1.0,
      zoomControl: true,
      attributionControl: false,
    }).setView([initY, initX], initZoom)

    let failedTiles = 0
    let loadedTiles = 0
    setTileOfflineHint(false)

    class CustomTileLayer extends L.TileLayer {
      getTileUrl(coords: L.Coords): string {
        const { x, y, z } = coords
        if (x < 0 || y < 0) return ""
        const maxTileX = Math.ceil(
          config.imageWidth / 256 / 2 ** (config.maxZoom - z)
        )
        const maxTileY = Math.ceil(
          config.imageHeight / 256 / 2 ** (config.maxZoom - z)
        )
        if (x >= maxTileX || y >= maxTileY) return ""
        return `${MAP_TILE_BASE}/${config.worldName}/${z}/${x}_${y}.webp`
      }
    }

    const tileLayer = new CustomTileLayer("", {
      maxZoom: config.maxZoom + 3,
      maxNativeZoom: config.maxZoom,
      minZoom: config.minZoom,
      tileSize: 256,
      noWrap: true,
    })

    tileLayer.on("tileload", () => {
      loadedTiles += 1
      if (loadedTiles > 0) setTileOfflineHint(false)
    })
    tileLayer.on("tileerror", () => {
      failedTiles += 1
      if (loadedTiles === 0 && failedTiles >= 4) {
        setTileOfflineHint(true)
      }
    })
    tileLayer.addTo(map)

    const routeLayer = L.layerGroup().addTo(map)

    map.on("click", (event: L.LeafletMouseEvent) => {
      if (!editModeRef.current) return
      onAddPointRef.current?.({
        x: event.latlng.lng,
        y: event.latlng.lat,
        worldKey: worldKeyRef.current,
      })
    })

    mapRef.current = map
    routeLayerRef.current = routeLayer

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize()
    })
    resizeObserver.observe(container)

    const timer = window.setTimeout(() => {
      map.invalidateSize()
    }, 80)

    return () => {
      window.clearTimeout(timer)
      resizeObserver.disconnect()
      map.remove()
      mapRef.current = null
      routeLayerRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [worldKey])

  // 当加载新路线或显式重置视角时定位到路线中心
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const resolvedKey = WORLD_CONFIGS[worldKey] ? worldKey : "w01_v13"
    const config = WORLD_CONFIGS[resolvedKey]
    if (
      centerPosition &&
      (centerPosition.x !== 0 || centerPosition.y !== 0)
    ) {
      map.setView([centerPosition.y, centerPosition.x], config.maxZoom, {
        animate: false,
      })
    } else {
      const center = getGameCenter(config)
      map.setView([center.y, center.x], config.minZoom + 1, { animate: false })
    }
  }, [centerPosition, viewResetToken, worldKey])

  // 渲染路线折线、点位圆点与高亮选中点
  useEffect(() => {
    const layer = routeLayerRef.current
    if (!layer) return
    layer.clearLayers()

    if (!routePoints || routePoints.length === 0) return

    const latLngs: L.LatLngExpression[] = routePoints.map((point) => [
      point.position[1],
      point.position[0],
    ])

    if (latLngs.length > 1) {
      L.polyline(latLngs, {
        color: "#409eff",
        weight: 2,
        opacity: 0.75,
        smoothFactor: 1,
        pane: "overlayPane",
      }).addTo(layer)
    }

    routePoints.forEach((point, index) => {
      const [gameX, gameY] = point.position
      const isTarget = point.point_type === "TARGET"
      let fillColor = "#0000FF"
      if (point.action && point.action !== "") {
        fillColor = "#00FF00"
      } else if (point.move_mode === "WALK") {
        fillColor = "#000000"
      } else if (point.move_mode === "JUMP") {
        fillColor = "#ffffff"
      }

      const marker = L.circleMarker([gameY, gameX], {
        stroke: isTarget,
        weight: 2,
        color: isTarget ? "#FF0000" : "#000000",
        fillColor,
        fillOpacity: 1,
        radius: 5,
        pane: "markerPane",
      })

      marker.on("click", (event: L.LeafletMouseEvent) => {
        if (editModeRef.current) return
        L.DomEvent.stopPropagation(event)
        onSelectPointRef.current?.(index)
      })

      marker.addTo(layer)
    })

    if (
      selectedPointIndex >= 0 &&
      selectedPointIndex < routePoints.length
    ) {
      const selectedPoint = routePoints[selectedPointIndex]
      L.circleMarker(
        [selectedPoint.position[1], selectedPoint.position[0]],
        {
          stroke: true,
          weight: 2,
          color: "#111827",
          fillColor: "#FFFF00",
          fillOpacity: 1,
          radius: 6,
          pane: "markerPane",
        }
      ).addTo(layer)
    }
  }, [routePoints, selectedPointIndex])

  return (
    <div
      className={`relative isolate z-0 h-full w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-950 ${
        editMode
          ? "[&_.leaflet-container]:cursor-crosshair! [&_.leaflet-grab]:cursor-crosshair!"
          : ""
      }`}
    >
      <div
        ref={containerRef}
        className="h-full w-full"
        style={{
          backgroundImage:
            "radial-gradient(circle, rgba(148,163,184,0.28) 1px, transparent 1px)",
          backgroundSize: "20px 20px",
        }}
      />
      {tileOfflineHint ? (
        <div className="pointer-events-none absolute bottom-2 left-2 z-[500] rounded-md bg-slate-900/75 px-2.5 py-1 text-xs text-slate-100 shadow-xs">
          地图底图加载失败（当前可能离线），仍可正常编辑路线点位
        </div>
      ) : null}
    </div>
  )
}
