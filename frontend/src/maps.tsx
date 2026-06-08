import { useEffect, useMemo, useRef, useState } from "react";
import AMapLoader from "@amap/amap-jsapi-loader";
import type { AppConfig, Challenge, ChallengeCell } from "./types";

type MapProps = {
  config: AppConfig | null;
  challenge?: Challenge | null;
  cells?: ChallengeCell[];
  unlocked?: Set<string>;
  mine?: Set<string>;
  selectedCenter?: { lat: number; lng: number };
  onCenterChange?: (center: { lat: number; lng: number }) => void;
  onCellClick?: (cellId: string) => void;
  className?: string;
};

type AMapContext = {
  map: any;
  AMap: any;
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
  let minLat = cells[0].lat;
  let maxLat = cells[0].lat;
  let minLng = cells[0].lng;
  let maxLng = cells[0].lng;
  for (const cell of cells) {
    minLat = Math.min(minLat, cell.lat);
    maxLat = Math.max(maxLat, cell.lat);
    minLng = Math.min(minLng, cell.lng);
    maxLng = Math.max(maxLng, cell.lng);
  }
  return { minLat, maxLat, minLng, maxLng };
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
  selectedCenter,
  onCenterChange,
  className,
}: MapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const overlaysRef = useRef<any[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!config?.has_amap || !containerRef.current || mapRef.current) return;
    loadAmap(config, ["AMap.Scale", "AMap.ControlBar"])
      .then((AMap: any) => {
        const center = selectedCenter
          ? [selectedCenter.lng, selectedCenter.lat]
          : challenge
            ? [challenge.center_lng, challenge.center_lat]
            : [116.4074, 39.9042];
        const map = new AMap.Map(containerRef.current, {
          zoom: challenge ? 15 : 13,
          center,
          viewMode: "2D",
          mapStyle: "amap://styles/whitesmoke",
        });
        map.addControl(new AMap.Scale());
        map.on("click", (event: any) => {
          onCenterChange?.({ lat: event.lnglat.lat, lng: event.lnglat.lng });
        });
        mapRef.current = { map, AMap } satisfies AMapContext;
      })
      .catch((err) => setError(String(err)));
  }, [challenge, config, onCenterChange, selectedCenter]);

  useEffect(() => {
    const holder = mapRef.current;
    if (!holder) return;
    const { map, AMap } = holder;
    overlaysRef.current.forEach((overlay) => map.remove(overlay));
    overlaysRef.current = [];
    if (challenge) {
      const circle = new AMap.Circle({
        center: [challenge.center_lng, challenge.center_lat],
        radius: challenge.radius_m,
        strokeColor: "#1f7a68",
        strokeWeight: 2,
        strokeOpacity: 0.8,
        fillColor: "#1f7a68",
        fillOpacity: 0.08,
      });
      overlaysRef.current.push(circle);
      map.add(circle);
      map.setCenter([challenge.center_lng, challenge.center_lat]);
      map.setZoom(challenge.radius_m > 1000 ? 13 : 15);
    } else if (selectedCenter) {
      const marker = new AMap.Marker({
        position: [selectedCenter.lng, selectedCenter.lat],
      });
      overlaysRef.current.push(marker);
      map.add(marker);
      map.setCenter([selectedCenter.lng, selectedCenter.lat]);
    }
    for (const cell of cells) {
      const marker = new AMap.CircleMarker({
        center: [cell.lng, cell.lat],
        radius: mine.has(cell.cell_id) ? 7 : unlocked.has(cell.cell_id) ? 5 : 3,
        fillColor: mine.has(cell.cell_id)
          ? "#f59e0b"
          : unlocked.has(cell.cell_id)
            ? "#10b981"
            : "#334155",
        fillOpacity: unlocked.has(cell.cell_id) || mine.has(cell.cell_id) ? 0.82 : 0.18,
        strokeWeight: 0,
      });
      overlaysRef.current.push(marker);
      map.add(marker);
    }
  }, [challenge, cells, mine, selectedCenter, unlocked]);

  return (
    <div className={`mapSurface ${className || ""}`}>
      <div ref={containerRef} className="amapContainer" />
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
  selectedCenter,
  onCenterChange,
  onCellClick,
  className,
}: MapProps) {
  const cellBounds = useMemo(() => bounds(cells), [cells]);
  const visibleCells = cells.slice(0, 800);
  const center = selectedCenter || {
    lat: challenge?.center_lat || 39.9042,
    lng: challenge?.center_lng || 116.4074,
  };
  const rows = Math.max(1, Math.ceil(Math.sqrt(Math.max(visibleCells.length, 1))));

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
      <div className="mockGrid" style={{ gridTemplateColumns: `repeat(${rows}, 1fr)` }}>
        {visibleCells.length ? (
          visibleCells.map((cell) => {
            const mineCell = mine.has(cell.cell_id);
            const unlockedCell = unlocked.has(cell.cell_id);
            return (
              <button
                key={cell.cell_id}
                className={`hex ${unlockedCell ? "hexUnlocked" : ""} ${mineCell ? "hexMine" : ""}`}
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
          : ""}
      </div>
    </div>
  );
}
