import { useEffect, useMemo, useRef, useState } from "react";
import AMapLoader from "@amap/amap-jsapi-loader";
import { cellToBoundary } from "h3-js";
import { Minus, Plus } from "lucide-react";
import type { AppConfig, Challenge, ChallengeCell } from "./types";

export type MapPosition = {
  lat: number;
  lng: number;
  mode: "gps" | "simulator";
  label?: string;
};

type MapProps = {
  config: AppConfig | null;
  challenge?: Challenge | null;
  cells?: ChallengeCell[];
  unlocked?: Set<string>;
  mine?: Set<string>;
  currentPosition?: MapPosition | null;
  currentCellId?: string | null;
  selectedCenter?: { lat: number; lng: number };
  selectedRadiusM?: number;
  rotationDeg?: number;
  onCenterChange?: (center: { lat: number; lng: number }) => void;
  onCellClick?: (cellId: string) => void;
  className?: string;
};

type AMapContext = {
  map: any;
  AMap: any;
};

type CellStyleState = {
  currentCellId: string | null;
  mine: Set<string>;
  unlocked: Set<string>;
};

type PositionOverlayState = {
  marker: any;
  ring: any;
};

declare global {
  interface Window {
    _AMapSecurityConfig?: { securityJsCode: string };
    AMap?: any;
  }
}

let amapPromise: Promise<any> | null = null;

export function loadAmap(config: AppConfig | null, plugins: string[] = []) {
  if (!config?.has_amap) {
    return Promise.reject(new Error("高德 Key 未配置"));
  }
  window._AMapSecurityConfig = {
    securityJsCode: config.amap_security_code,
  };
  const existing = new Set<string>((window as any).__mapgameAmapPlugins || []);
  const mergedPlugins = Array.from(new Set([...existing, ...plugins]));
  amapPromise = AMapLoader.load({
    key: config.amap_key,
    version: "2.0",
    plugins: mergedPlugins,
  });
  (window as any).__mapgameAmapPlugins = mergedPlugins;
  return amapPromise;
}

function bounds(cells: ChallengeCell[]) {
  if (cells.length === 0) return null;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;
  let minLng = Number.POSITIVE_INFINITY;
  let maxLng = Number.NEGATIVE_INFINITY;
  for (const cell of cells) {
    for (const [lat, lng] of safeCellBoundary(cell.cell_id)) {
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
      minLng = Math.min(minLng, lng);
      maxLng = Math.max(maxLng, lng);
    }
  }
  if (!Number.isFinite(minLat)) return null;
  return { minLat, maxLat, minLng, maxLng };
}

function safeCellBoundary(cellId: string) {
  try {
    return cellToBoundary(cellId);
  } catch {
    return [];
  }
}

function cellStyle(
  cellId: string,
  unlocked: Set<string>,
  mine: Set<string>,
  currentCellId?: string | null
) {
  const currentCell = currentCellId === cellId;
  if (mine.has(cellId)) {
    return {
      fillColor: "#f59e0b",
      fillOpacity: currentCell ? 0.56 : 0.44,
      strokeColor: "#2563eb",
      strokeOpacity: currentCell ? 0.78 : 0.14,
      strokeWeight: currentCell ? 2 : 0.6,
      zIndex: currentCell ? 50 : 32,
    };
  }
  if (unlocked.has(cellId)) {
    return {
      fillColor: "#f59e0b",
      fillOpacity: currentCell ? 0.54 : 0.4,
      strokeColor: "#2563eb",
      strokeOpacity: currentCell ? 0.78 : 0.12,
      strokeWeight: currentCell ? 2 : 0.5,
      zIndex: currentCell ? 50 : 28,
    };
  }
  return {
    fillColor: "#173f36",
    fillOpacity: 0.22,
    strokeColor: currentCell ? "#2563eb" : "#173f36",
    strokeOpacity: currentCell ? 0.72 : 0,
    strokeWeight: currentCell ? 2 : 0,
    zIndex: currentCell ? 50 : 20,
  };
}

function normalizeRotation(value = 0) {
  return ((value % 360) + 360) % 360;
}

function removeOverlays(map: any, overlays: any[]) {
  for (const overlay of overlays) {
    if (!overlay) continue;
    try {
      map.remove(overlay);
    } catch {
      overlay.setMap?.(null);
    }
  }
}

function applyOverlayOptions(overlay: any, options: Record<string, unknown>) {
  if (overlay?.setOptions) {
    overlay.setOptions(options);
  }
}

function addChangedCells(previous: Set<string>, next: Set<string>, changed: Set<string>) {
  for (const cellId of previous) {
    if (!next.has(cellId)) changed.add(cellId);
  }
  for (const cellId of next) {
    if (!previous.has(cellId)) changed.add(cellId);
  }
}

function cloneCellStyleState(
  unlocked: Set<string>,
  mine: Set<string>,
  currentCellId?: string | null
): CellStyleState {
  return {
    currentCellId: currentCellId || null,
    mine: new Set(mine),
    unlocked: new Set(unlocked),
  };
}

function positionOverlayOptions(currentPosition: MapPosition) {
  const simulator = currentPosition.mode === "simulator";
  const color = simulator ? "#2563eb" : "#ef4444";
  const center = [currentPosition.lng, currentPosition.lat];
  return {
    marker: {
      center,
      radius: simulator ? 8 : 7,
      fillColor: color,
      fillOpacity: 0.95,
      strokeColor: "#ffffff",
      strokeWeight: 3,
      zIndex: 60,
    },
    ring: {
      center,
      radius: simulator ? 14 : 12,
      fillColor: color,
      fillOpacity: 0.16,
      strokeColor: color,
      strokeOpacity: 0.5,
      strokeWeight: 2,
      zIndex: 58,
    },
  };
}

export function ChallengeMap(props: MapProps) {
  if (props.config?.has_amap) {
    return <AmapView {...props} />;
  }
  return <MockMap {...props} />;
}

function AmapView({
  config,
  challenge,
  cells = [],
  unlocked = new Set(),
  mine = new Set(),
  currentPosition,
  currentCellId,
  selectedCenter,
  selectedRadiusM,
  rotationDeg = 0,
  onCenterChange,
  onCellClick,
  className,
}: MapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const staticOverlaysRef = useRef<any[]>([]);
  const cellPolygonsRef = useRef<Map<string, any>>(new Map());
  const previousCellStyleRef = useRef<CellStyleState | null>(null);
  const positionOverlaysRef = useRef<PositionOverlayState | null>(null);
  const onCenterChangeRef = useRef(onCenterChange);
  const onCellClickRef = useRef(onCellClick);
  const fitKeyRef = useRef("");
  const [error, setError] = useState("");
  const [mapReady, setMapReady] = useState(0);
  const [zoom, setZoom] = useState(challenge ? 15 : 13);

  onCenterChangeRef.current = onCenterChange;
  onCellClickRef.current = onCellClick;

  useEffect(() => {
    if (!config?.has_amap || !containerRef.current || mapRef.current) return;
    loadAmap(config, ["AMap.ControlBar"])
      .then((AMap: any) => {
        const center = selectedCenter
          ? [selectedCenter.lng, selectedCenter.lat]
          : challenge
            ? [challenge.center_lng, challenge.center_lat]
            : [116.4074, 39.9042];
        const map = new AMap.Map(containerRef.current, {
          zoom,
          center,
          rotation: normalizeRotation(rotationDeg),
          rotateEnable: true,
          viewMode: "2D",
          mapStyle: "amap://styles/whitesmoke",
        });
        map.on("zoomchange", () => setZoom(map.getZoom()));
        map.on("click", (event: any) => {
          onCenterChangeRef.current?.({ lat: event.lnglat.lat, lng: event.lnglat.lng });
        });
        mapRef.current = { map, AMap } satisfies AMapContext;
        setMapReady((value) => value + 1);
      })
      .catch((err) => setError(String(err)));
  }, [challenge, config, selectedCenter]);

  function zoomBy(delta: number) {
    const holder = mapRef.current;
    if (!holder) return;
    const { map } = holder;
    const nextZoom = Math.max(3, Math.min(20, map.getZoom() + delta));
    map.setZoom(nextZoom);
    setZoom(nextZoom);
  }

  useEffect(() => {
    const holder = mapRef.current;
    if (!holder) return;
    holder.map.setRotation?.(normalizeRotation(rotationDeg), true);
  }, [mapReady, rotationDeg]);

  useEffect(() => {
    const holder = mapRef.current;
    if (!holder) return;
    const { map, AMap } = holder;
    removeOverlays(map, staticOverlaysRef.current);
    staticOverlaysRef.current = [];
    cellPolygonsRef.current.clear();
    previousCellStyleRef.current = null;
    const fitKey = challenge
      ? `${challenge.id}:${cells.length}`
      : selectedCenter
        ? `center:${selectedCenter.lat.toFixed(6)}:${selectedCenter.lng.toFixed(6)}:${selectedRadiusM || 0}`
        : "";
    const shouldFitView = Boolean(fitKey && fitKeyRef.current !== fitKey);

    if (challenge) {
      const circle = new AMap.Circle({
        center: [challenge.center_lng, challenge.center_lat],
        radius: challenge.radius_m,
        strokeColor: "#0f766e",
        strokeWeight: 1.2,
        strokeOpacity: 0.4,
        fillColor: "#0f766e",
        fillOpacity: 0,
        zIndex: 8,
      });
      staticOverlaysRef.current.push(circle);
      map.add(circle);
      if (shouldFitView) {
        map.setCenter([challenge.center_lng, challenge.center_lat]);
        map.setZoom(challenge.radius_m > 1000 ? 13 : 15);
      }
    } else if (selectedCenter) {
      const marker = new AMap.Marker({
        position: [selectedCenter.lng, selectedCenter.lat],
      });
      staticOverlaysRef.current.push(marker);
      map.add(marker);
      if (selectedRadiusM) {
        const range = new AMap.Circle({
          center: [selectedCenter.lng, selectedCenter.lat],
          radius: selectedRadiusM,
          strokeColor: "#0f766e",
          strokeWeight: 1.5,
          strokeOpacity: 0.58,
          fillColor: "#0f766e",
          fillOpacity: 0.1,
          zIndex: 8,
        });
        staticOverlaysRef.current.push(range);
        map.add(range);
      }
      if (shouldFitView) {
        map.setCenter([selectedCenter.lng, selectedCenter.lat]);
        if (selectedRadiusM && selectedRadiusM >= 1000) {
          map.setZoom(13);
        }
      }
    }
    const fitOverlays = [...staticOverlaysRef.current];
    for (const cell of cells) {
      const boundary = safeCellBoundary(cell.cell_id);
      if (!boundary.length) continue;
      const style = cellStyle(cell.cell_id, unlocked, mine, currentCellId);
      const polygon = new AMap.Polygon({
        path: boundary.map(([lat, lng]) => [lng, lat]),
        ...style,
        cursor: onCellClick ? "pointer" : "default",
      });
      if (onCellClick) {
        polygon.on("click", () => onCellClickRef.current?.(cell.cell_id));
      }
      cellPolygonsRef.current.set(cell.cell_id, polygon);
      staticOverlaysRef.current.push(polygon);
      fitOverlays.push(polygon);
      map.add(polygon);
    }
    previousCellStyleRef.current = cloneCellStyleState(unlocked, mine, currentCellId);
    if (fitOverlays.length > 1 && map.setFitView && shouldFitView) {
      map.setFitView(fitOverlays, false, [24, 24, 24, 24], challenge?.radius_m && challenge.radius_m > 1000 ? 13 : 15);
      fitKeyRef.current = fitKey;
    } else if (shouldFitView) {
      fitKeyRef.current = fitKey;
    }
  }, [
    cells,
    challenge?.center_lat,
    challenge?.center_lng,
    challenge?.id,
    challenge?.radius_m,
    mapReady,
    selectedCenter?.lat,
    selectedCenter?.lng,
    selectedRadiusM,
  ]);

  useEffect(() => {
    const polygons = cellPolygonsRef.current;
    if (!mapRef.current || polygons.size === 0) return;
    const previous = previousCellStyleRef.current;
    const next = cloneCellStyleState(unlocked, mine, currentCellId);
    const changed = new Set<string>();

    if (!previous) {
      for (const cellId of polygons.keys()) changed.add(cellId);
    } else {
      addChangedCells(previous.unlocked, next.unlocked, changed);
      addChangedCells(previous.mine, next.mine, changed);
      if (previous.currentCellId) changed.add(previous.currentCellId);
      if (next.currentCellId) changed.add(next.currentCellId);
    }

    for (const cellId of changed) {
      const polygon = polygons.get(cellId);
      if (!polygon) continue;
      applyOverlayOptions(polygon, cellStyle(cellId, next.unlocked, next.mine, next.currentCellId));
    }
    previousCellStyleRef.current = next;
  }, [currentCellId, mapReady, mine, unlocked]);

  useEffect(() => {
    const holder = mapRef.current;
    if (!holder) return;
    const { map, AMap } = holder;
    if (!currentPosition) {
      const existing = positionOverlaysRef.current;
      if (existing) {
        removeOverlays(map, [existing.ring, existing.marker]);
        positionOverlaysRef.current = null;
      }
      return;
    }

    const options = positionOverlayOptions(currentPosition);
    const existing = positionOverlaysRef.current;
    if (!existing) {
      const ring = new AMap.CircleMarker(options.ring);
      const marker = new AMap.CircleMarker(options.marker);
      positionOverlaysRef.current = { ring, marker };
      map.add([ring, marker]);
      return;
    }

    existing.ring.setCenter?.(options.ring.center);
    existing.marker.setCenter?.(options.marker.center);
    applyOverlayOptions(existing.ring, options.ring);
    applyOverlayOptions(existing.marker, options.marker);
  }, [currentPosition?.lat, currentPosition?.lng, currentPosition?.mode, mapReady]);

  return (
    <div className={`mapSurface ${className || ""}`}>
      <div ref={containerRef} className="amapContainer" />
      <MapZoomControls onZoomIn={() => zoomBy(1)} onZoomOut={() => zoomBy(-1)} />
      {error ? (
        <div className="mapNotice">
          高德地图加载失败，当前可切换到模拟模式继续测试。{error}
        </div>
      ) : null}
    </div>
  );
}

function MockMap({
  challenge,
  cells = [],
  unlocked = new Set(),
  mine = new Set(),
  currentPosition,
  currentCellId,
  selectedCenter,
  selectedRadiusM,
  rotationDeg = 0,
  onCenterChange,
  onCellClick,
  className,
}: MapProps) {
  const cellBounds = useMemo(() => bounds(cells), [cells]);
  const [mockZoom, setMockZoom] = useState(1);
  const visibleCells = cells.slice(0, 800);
  const center = selectedCenter || {
    lat: challenge?.center_lat || 39.9042,
    lng: challenge?.center_lng || 116.4074,
  };
  const columns = Math.max(6, Math.ceil(Math.sqrt(Math.max(visibleCells.length, 1))));

  return (
    <div
      className={`mapSurface mockMap ${className || ""}`}
      onClick={(event) => {
        if (!onCenterChange || challenge) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width - 0.5;
        const y = (event.clientY - rect.top) / rect.height - 0.5;
        onCenterChange({
          lat: center.lat - y * 0.02,
          lng: center.lng + x * 0.02,
        });
      }}
    >
      <MapZoomControls
        onZoomIn={() => setMockZoom((value) => Math.min(1.7, Number((value + 0.15).toFixed(2))))}
        onZoomOut={() => setMockZoom((value) => Math.max(0.65, Number((value - 0.15).toFixed(2))))}
      />
      <div
        className="mockGrid"
        style={{
          gridTemplateColumns: `repeat(${columns}, minmax(20px, 1fr))`,
          transform: `scale(${mockZoom}) rotate(${rotationDeg}deg)`,
        }}
      >
        {visibleCells.length ? (
          visibleCells.map((cell) => {
            const mineCell = mine.has(cell.cell_id);
            const unlockedCell = unlocked.has(cell.cell_id);
            return (
              <button
                key={cell.cell_id}
                className={`hex ${unlockedCell ? "hexUnlocked" : ""} ${mineCell ? "hexMine" : ""} ${currentCellId === cell.cell_id ? "hexCurrent" : ""}`}
                title={cell.cell_id}
                onClick={(event) => {
                  event.stopPropagation();
                  onCellClick?.(cell.cell_id);
                }}
              />
            );
          })
        ) : (
          <div className="mockEmpty">
            <div className="mockPin" />
            <strong>{challenge?.place_name || "选择挑战中心"}</strong>
            <span>
              {center.lat.toFixed(4)}, {center.lng.toFixed(4)}
            </span>
          </div>
        )}
      </div>
      <div className="mapNotice">
        当前为模拟地图模式。配置高德 Key 后会自动切换真实地图。
        {cellBounds
          ? ` 范围 ${cellBounds.minLat.toFixed(3)}-${cellBounds.maxLat.toFixed(3)}`
          : selectedRadiusM
            ? ` 半径 ${selectedRadiusM} 米`
            : ""}
      </div>
    </div>
  );
}

function MapZoomControls({
  onZoomIn,
  onZoomOut,
}: {
  onZoomIn: () => void;
  onZoomOut: () => void;
}) {
  return (
    <div className="mapZoomControls" aria-label="地图缩放">
      <button type="button" onClick={onZoomIn} title="放大地图">
        <Plus size={18} />
      </button>
      <button type="button" onClick={onZoomOut} title="缩小地图">
        <Minus size={18} />
      </button>
    </div>
  );
}
