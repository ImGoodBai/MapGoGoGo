import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BarChart3,
  Compass,
  Copy,
  Flag,
  Home,
  LocateFixed,
  MapPin,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Smartphone,
  Trophy,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cellToLatLng, gridDisk, latLngToCell } from "h3-js";
import { api } from "./api";
import { ChallengeMap, loadAmap } from "./maps";
import type { MapPosition } from "./maps";
import type {
  AppConfig,
  Challenge,
  ChallengeCell,
  LeaderboardRow,
  Participant,
} from "./types";

type View = "home" | "challenge" | "create" | "admin";

type SelectedPlace = {
  name: string;
  lat: number;
  lng: number;
  address?: string;
  source: "search" | "gps" | "map";
};

type PlaceSuggestion = {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
};

type SimDirection = "north" | "south" | "west" | "east";

const defaultPlace: SelectedPlace = {
  name: "",
  lat: 39.9042,
  lng: 116.4074,
  source: "map",
};

function pct(value: number) {
  return `${Math.round(value * 100)}%`;
}

function isWeChat() {
  return /MicroMessenger/i.test(navigator.userAgent);
}

function isMobile() {
  return (
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (window.matchMedia?.("(max-width: 860px)").matches && navigator.maxTouchPoints > 0)
  );
}

function isDesktopSimulatorLayout() {
  return Boolean(
    window.matchMedia?.("(min-width: 960px)").matches && navigator.maxTouchPoints === 0
  );
}

function cellPoint(cellId: string) {
  try {
    const [lat, lng] = cellToLatLng(cellId);
    return { lat, lng };
  } catch {
    return null;
  }
}

function initialCellForChallenge(challenge: Challenge, cells: ChallengeCell[]) {
  if (cells.length === 0) return "";
  const cellIds = new Set(cells.map((cell) => cell.cell_id));
  try {
    const centerCell = latLngToCell(
      challenge.center_lat,
      challenge.center_lng,
      challenge.h3_resolution
    );
    if (cellIds.has(centerCell)) return centerCell;
  } catch {
    // Fall back to nearest stored cell below.
  }
  return cells.reduce((best, cell) => {
    const bestScore =
      (best.lat - challenge.center_lat) ** 2 + (best.lng - challenge.center_lng) ** 2;
    const score =
      (cell.lat - challenge.center_lat) ** 2 + (cell.lng - challenge.center_lng) ** 2;
    return score < bestScore ? cell : best;
  }, cells[0]).cell_id;
}

function neighborInDirection(
  currentCellId: string,
  direction: SimDirection,
  allowedCells: Set<string>
) {
  const current = cellPoint(currentCellId);
  if (!current) return null;
  const candidates = gridDisk(currentCellId, 1)
    .filter((cellId) => cellId !== currentCellId && allowedCells.has(cellId))
    .map((cellId) => {
      const point = cellPoint(cellId);
      if (!point) return null;
      return {
        cellId,
        deltaLat: point.lat - current.lat,
        deltaLng: point.lng - current.lng,
      };
    })
    .filter(Boolean) as { cellId: string; deltaLat: number; deltaLng: number }[];
  if (candidates.length === 0) return null;

  const scored = candidates.map((item) => {
    if (direction === "north") return { ...item, score: item.deltaLat };
    if (direction === "south") return { ...item, score: -item.deltaLat };
    if (direction === "east") return { ...item, score: item.deltaLng };
    return { ...item, score: -item.deltaLng };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.score > 0 ? scored[0].cellId : null;
}

export function App() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [participant, setParticipant] = useState<Participant | null>(null);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [activeChallengeId, setActiveChallengeId] = useState<string>("");
  const [view, setView] = useState<View>("home");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const challengeId = params.get("challenge");
    if (challengeId) {
      setActiveChallengeId(challengeId);
      setView("challenge");
    }
    Promise.all([api.config(), api.me(), api.listChallenges()])
      .then(([cfg, me, list]) => {
        setConfig(cfg);
        setParticipant(me.participant);
        setChallenges(list.challenges);
        if (!challengeId && list.challenges[0]) {
          setActiveChallengeId(list.challenges[0].id);
        }
      })
      .catch((err) => setError(String(err)))
      .finally(() => setLoading(false));
  }, []);

  async function refreshChallenges() {
    const list = await api.listChallenges();
    setChallenges(list.challenges);
    if (!activeChallengeId && list.challenges[0]) {
      setActiveChallengeId(list.challenges[0].id);
    }
  }

  const activeChallenge = challenges.find((item) => item.id === activeChallengeId);

  return (
    <main className="appShell">
      <header className="topBar">
        <button className="brand" onClick={() => setView("home")}>
          <span className="brandMark">
            <Compass size={19} />
          </span>
          <span>
            <strong>点亮挑战</strong>
            <small>一起走路点亮这片区域</small>
          </span>
        </button>
        <nav>
          <button className={view === "home" ? "active" : ""} onClick={() => setView("home")}>
            挑战
          </button>
          <button className={view === "create" ? "active" : ""} onClick={() => setView("create")}>
            发起
          </button>
          <button className={view === "admin" ? "active" : ""} onClick={() => setView("admin")}>
            后台
          </button>
        </nav>
      </header>

      {error ? <div className="banner errorBanner">{error}</div> : null}
      {config && !config.has_amap ? (
        <div className="banner">
          高德 Key 未配置，当前使用模拟地图模式。业务流程可完整测试，真实地图需配置
          <code>AMAP_KEY</code> 和 <code>AMAP_SECURITY_CODE</code>。
        </div>
      ) : null}
      {isWeChat() ? (
        <div className="banner">
          当前在微信内打开。正式点亮建议点右上角，选择在系统浏览器打开。
        </div>
      ) : null}
      {!isMobile() ? (
        <div className="banner">
          桌面端适合创建和查看。真实 GPS 点亮请用手机系统浏览器打开。
        </div>
      ) : null}

      {loading ? (
        <section className="panel heroPanel">正在加载挑战...</section>
      ) : view === "home" ? (
        <HomeView
          challenges={challenges}
          onCreate={() => setView("create")}
          onOpen={(id) => {
            setActiveChallengeId(id);
            setView("challenge");
          }}
        />
      ) : view === "create" ? (
        <CreateView
          config={config}
          participant={participant}
          onCreated={async (challenge) => {
            await refreshChallenges();
            setActiveChallengeId(challenge.id);
            setView("challenge");
          }}
        />
      ) : view === "admin" ? (
        <AdminView />
      ) : activeChallenge ? (
        <ChallengeView
          config={config}
          challengeId={activeChallenge.id}
          participant={participant}
          onBack={async () => {
            await refreshChallenges();
            setView("home");
          }}
        />
      ) : (
        <section className="panel heroPanel">
          <h1>还没有挑战</h1>
          <button className="primaryButton" onClick={() => setView("create")}>
            发起第一个挑战
          </button>
        </section>
      )}
    </main>
  );
}

function HomeView({
  challenges,
  onCreate,
  onOpen,
}: {
  challenges: Challenge[];
  onCreate: () => void;
  onOpen: (id: string) => void;
}) {
  return (
    <section className="contentGrid">
      <div className="panel heroPanel">
        <span className="eyebrow">MVP Demo</span>
        <h1>发起一个范围，大家一起点亮。</h1>
        <p>
          先用 H5 验证玩法：学校、公园、街区都可以成为挑战。保持页面打开，走过的格子会被点亮。
        </p>
        <div className="heroActions">
          <button className="primaryButton" onClick={onCreate}>
            <Plus size={18} />
            发起挑战
          </button>
          <button
            className="secondaryButton"
            onClick={() => challenges[0] && onOpen(challenges[0].id)}
            disabled={!challenges[0]}
          >
            <Play size={18} />
            打开最新挑战
          </button>
        </div>
      </div>
      <div className="challengeList">
        {challenges.length === 0 ? (
          <div className="panel emptyPanel">
            <MapPin />
            <strong>还没有挑战</strong>
            <span>先发起一个测试挑战。</span>
          </div>
        ) : (
          challenges.map((challenge) => (
            <button
              key={challenge.id}
              className="challengeCard"
              onClick={() => onOpen(challenge.id)}
            >
              <span className="statusPill">{challenge.status}</span>
              <h2>{challenge.name}</h2>
              <p>{challenge.place_name}</p>
              <div className="progressLine">
                <span style={{ width: pct(challenge.stats.progress) }} />
              </div>
              <footer>
                <span>{pct(challenge.stats.progress)} 完成</span>
                <span>{challenge.stats.participant_count} 人参与</span>
              </footer>
            </button>
          ))
        )}
      </div>
    </section>
  );
}

function CreateView({
  config,
  participant,
  onCreated,
}: {
  config: AppConfig | null;
  participant: Participant | null;
  onCreated: (challenge: Challenge) => void;
}) {
  const [place, setPlace] = useState<SelectedPlace>(defaultPlace);
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [radius, setRadius] = useState(500);
  const [duration, setDuration] = useState(72);
  const [resolution, setResolution] = useState(10);
  const [busy, setBusy] = useState(false);
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState("");
  const canCreate = name.trim().length >= 2 && place.name.trim().length > 0;

  function applyPlace(next: SelectedPlace) {
    setPlace(next);
    if (!name.trim() || name.startsWith("一起点亮")) {
      setName(`一起点亮${next.name}`);
    }
  }

  async function searchPlaces() {
    const keyword = query.trim();
    if (!keyword) {
      setMessage("先输入学校、公园、商场或街区名称。");
      return;
    }
    setSearching(true);
    setMessage("");
    try {
      const AMap = await loadAmap(config, ["AMap.PlaceSearch"]);
      const placeSearch = new AMap.PlaceSearch({
        city: "全国",
        pageSize: 8,
        pageIndex: 1,
        extensions: "base",
      });
      const result = await new Promise<any>((resolve, reject) => {
        placeSearch.search(keyword, (status: string, data: any) => {
          if (status === "complete") resolve(data);
          else reject(new Error("地点搜索失败，请换个关键词。"));
        });
      });
      const pois = result?.poiList?.pois || [];
      const items = pois
        .filter((poi: any) => poi.location)
        .map((poi: any) => ({
          id: String(poi.id || `${poi.name}-${poi.location.lng}-${poi.location.lat}`),
          name: String(poi.name),
          address: [poi.cityname, poi.adname, poi.address].filter(Boolean).join(" · "),
          lat: Number(poi.location.lat),
          lng: Number(poi.location.lng),
        }));
      setSuggestions(items);
      if (items.length === 0) setMessage("没搜到地点，试试更完整的名称。");
    } catch (err) {
      setMessage(String(err));
    } finally {
      setSearching(false);
    }
  }

  async function useCurrentLocation() {
    if (!navigator.geolocation) {
      setMessage("当前浏览器不支持定位。");
      return;
    }
    setSearching(true);
    setMessage("正在获取当前位置...");
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const { latitude, longitude, accuracy } = position.coords;
          const converted = await api.convertGeo({ lat: latitude, lng: longitude });
          const next = {
            name: `当前位置 ${new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`,
            lat: converted.map_lat,
            lng: converted.map_lng,
            address: `定位精度约 ${Math.round(accuracy)} 米`,
            source: "gps" as const,
          };
          applyPlace(next);
          setMessage(`已使用当前位置，定位精度约 ${Math.round(accuracy)} 米。`);
        } catch (err) {
          setMessage(String(err));
        } finally {
          setSearching(false);
        }
      },
      (err) => {
        setMessage(`定位失败：${err.message}`);
        setSearching(false);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
  }

  async function create() {
    if (!canCreate) {
      setMessage("先搜索或定位选定一个真实地点。");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const result = await api.createChallenge({
        name: name.trim(),
        place_name: place.name,
        center_lat: place.lat,
        center_lng: place.lng,
        radius_m: radius,
        duration_hours: duration,
        h3_resolution: resolution,
      });
      onCreated(result.challenge);
    } catch (err) {
      setMessage(String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="creatorLayout">
      <div className="panel formPanel">
        <span className="eyebrow">发起挑战</span>
        <h1>选一个大家能走到的范围</h1>
        <label>
          挑战名称
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={40}
            placeholder="例如：今晚点亮学校操场"
          />
        </label>
        <div className="placePicker">
          <label>
            搜索真实地点
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") searchPlaces();
              }}
              placeholder="输入学校、公园、街区、商场"
            />
          </label>
          <div className="placeActions">
            <button className="secondaryButton" onClick={searchPlaces} disabled={searching}>
              <MapPin size={18} />
              {searching ? "搜索中" : "搜索"}
            </button>
            <button className="secondaryButton" onClick={useCurrentLocation} disabled={searching}>
              <LocateFixed size={18} />
              当前位置
            </button>
          </div>
          {suggestions.length > 0 ? (
            <div className="placeResults">
              {suggestions.map((item) => (
                <button
                  key={item.id}
                  onClick={() =>
                    applyPlace({
                      name: item.name,
                      address: item.address,
                      lat: item.lat,
                      lng: item.lng,
                      source: "search",
                    })
                  }
                  className={place.name === item.name && place.lat === item.lat ? "selected" : ""}
                >
                  <strong>{item.name}</strong>
                  <span>{item.address || `${item.lat.toFixed(5)}, ${item.lng.toFixed(5)}`}</span>
                </button>
              ))}
            </div>
          ) : null}
          <div className="selectedPlace">
            <strong>{place.name || "还未选定地点"}</strong>
            <span>
              {place.name
                ? `${place.address || "地图选点"} · ${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}`
                : "搜索地点、使用当前位置，或直接点击右侧地图选点。"}
            </span>
          </div>
        </div>
        <label>
          半径 {radius} 米
          <input
            type="range"
            min={100}
            max={2000}
            step={100}
            value={radius}
            onChange={(e) => setRadius(Number(e.target.value))}
          />
        </label>
        <label>
          挑战时长
          <select value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
            <option value={2}>2 小时</option>
            <option value={24}>1 天</option>
            <option value={72}>3 天</option>
            <option value={168}>7 天</option>
          </select>
        </label>
        <label>
          格子精度
          <select value={resolution} onChange={(e) => setResolution(Number(e.target.value))}>
            <option value={10}>稳定优先 res 10</option>
            <option value={11}>更细格子 res 11</option>
          </select>
        </label>
        <div className="hintBox">
          <strong>匿名创建</strong>
          <span>当前身份：{participant?.nickname || "匿名探索者"}</span>
          <span>挑战中心来自{place.source === "gps" ? "手机定位" : place.source === "search" ? "高德搜索" : "地图选点"}。</span>
        </div>
        {message ? <div className="inlineError">{message}</div> : null}
        <button className="primaryButton" onClick={create} disabled={busy || !canCreate}>
          <Flag size={18} />
          {busy ? "正在生成格子..." : "发布挑战"}
        </button>
      </div>
      <ChallengeMap
        config={config}
        selectedCenter={{ lat: place.lat, lng: place.lng }}
        onCenterChange={(center) =>
          applyPlace({
            name: "地图选点",
            lat: center.lat,
            lng: center.lng,
            address: "点击地图选择的中心点",
            source: "map",
          })
        }
        className="creatorMap"
      />
    </section>
  );
}

function ChallengeView({
  config,
  challengeId,
  participant,
  onBack,
}: {
  config: AppConfig | null;
  challengeId: string;
  participant: Participant | null;
  onBack: () => void | Promise<void>;
}) {
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [cells, setCells] = useState<ChallengeCell[]>([]);
  const [unlocked, setUnlocked] = useState<Set<string>>(new Set());
  const [mine, setMine] = useState<Set<string>>(new Set());
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);
  const [tracking, setTracking] = useState(false);
  const [message, setMessage] = useState("准备开始。保持页面打开，走动后会点亮格子。");
  const [permissionHint, setPermissionHint] = useState("");
  const [gpsPosition, setGpsPosition] = useState<MapPosition | null>(null);
  const [gpsCellId, setGpsCellId] = useState<string | null>(null);
  const [desktopMode, setDesktopMode] = useState(() => isDesktopSimulatorLayout());
  const [simCellId, setSimCellId] = useState("");
  const [simMine, setSimMine] = useState<Set<string>>(new Set());
  const [simMessage, setSimMessage] = useState("方向键每次移动一个真实 H3 格子。");
  const watchRef = useRef<number | null>(null);
  const cellIdSet = useMemo(() => new Set(cells.map((cell) => cell.cell_id)), [cells]);
  const simInitialCellId = useMemo(
    () => (challenge ? initialCellForChallenge(challenge, cells) : ""),
    [challenge, cells]
  );
  const visibleMine = useMemo(() => {
    if (!desktopMode) return mine;
    return simMine;
  }, [desktopMode, mine, simMine]);
  const simulatorPosition = useMemo<MapPosition | null>(() => {
    if (!desktopMode || !simCellId) return null;
    const point = cellPoint(simCellId);
    if (!point) return null;
    return {
      ...point,
      mode: "simulator",
      label: "本地模拟位置",
    };
  }, [desktopMode, simCellId]);
  const mapPosition = simulatorPosition || gpsPosition;
  const mapCellId = simulatorPosition ? simCellId : gpsCellId;

  async function load() {
    const [detail, board] = await Promise.all([
      api.getChallenge(challengeId),
      api.leaderboard(challengeId),
    ]);
    setChallenge(detail.challenge);
    setCells(detail.cells);
    setUnlocked(new Set(detail.unlocked.map((item) => item.cell_id)));
    setMine(new Set(detail.mine.map((item) => item.cell_id)));
    setLeaderboard(board.leaderboard);
  }

  useEffect(() => {
    load().catch((err) => setMessage(String(err)));
    return () => {
      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
    };
  }, [challengeId]);

  useEffect(() => {
    setGpsPosition(null);
    setGpsCellId(null);
    setSimCellId("");
    setSimMine(new Set());
    setSimMessage("方向键每次移动一个真实 H3 格子。");
  }, [challengeId]);

  useEffect(() => {
    const updateDesktopMode = () => setDesktopMode(isDesktopSimulatorLayout());
    window.addEventListener("resize", updateDesktopMode);
    return () => window.removeEventListener("resize", updateDesktopMode);
  }, []);

  useEffect(() => {
    if (!simInitialCellId) return;
    setSimCellId((prev) => (prev && cellIdSet.has(prev) ? prev : simInitialCellId));
    setSimMine((prev) => {
      const kept = [...prev].filter((cellId) => cellIdSet.has(cellId));
      if (kept.length > 0) return new Set(kept);
      return new Set([simInitialCellId]);
    });
  }, [cellIdSet, simInitialCellId]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && tracking) {
        setMessage("你刚才离开了挑战页，期间不会记录。回到页面后继续。");
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [tracking]);

  function explainGeoError(err: GeolocationPositionError) {
    if (err.code === err.PERMISSION_DENIED) {
      return {
        message: "定位权限被 Safari 或系统拒绝，页面无法开始记录。",
        hint:
          "如果没有看到弹窗，通常是之前拒绝过本站或 Safari 定位被关闭。请到 iPhone 设置 > 隐私与安全性 > 定位服务，确认 Safari 网站允许定位；也可以在 Safari 地址栏左侧的 aA/网站设置里把 map.suishouai.cn 的位置权限改为允许，然后刷新页面再点开始。",
      };
    }
    if (err.code === err.POSITION_UNAVAILABLE) {
      return {
        message: "暂时拿不到当前位置。",
        hint: "请确认手机定位服务已开启，Safari 可以访问位置，并尽量到室外或网络信号更好的位置重试。",
      };
    }
    if (err.code === err.TIMEOUT) {
      return {
        message: "定位请求超时。",
        hint: "请保持页面在前台，等待几秒后重试；如果一直超时，检查 Safari 的定位权限和手机网络。",
      };
    }
    return {
      message: `定位失败：${err.message}`,
      hint: "请检查 Safari 和系统定位权限后重试。",
    };
  }

  async function checkLocationPermission() {
    const permissionsApi = (navigator as any).permissions;
    if (!permissionsApi?.query) return "";
    try {
      const result = await permissionsApi.query({ name: "geolocation" as PermissionName });
      if (result.state === "denied") {
        return "浏览器显示本站定位权限已被拒绝，请先在 Safari 网站设置或 iPhone 定位服务里改为允许。";
      }
      if (result.state === "prompt") {
        return "浏览器应该会弹出定位授权，请选择允许。";
      }
      return "";
    } catch {
      return "";
    }
  }

  async function startTracking() {
    if (!navigator.geolocation) {
      setMessage("当前浏览器不支持定位，请换用手机系统浏览器测试。");
      setPermissionHint("");
      return;
    }
    setTracking(true);
    setPermissionHint("");
    setMessage("正在请求定位权限...");
    checkLocationPermission().then((hint) => {
      if (hint) setPermissionHint(hint);
    });
    try {
      if ("wakeLock" in navigator) {
        (navigator as any).wakeLock?.request?.("screen").catch(() => null);
      }
    } catch {
      // Wake lock is optional.
    }
    watchRef.current = navigator.geolocation.watchPosition(
      async (position) => {
        const { latitude, longitude, accuracy, speed } = position.coords;
        const result = await api.submitPosition(challengeId, {
          lat: latitude,
          lng: longitude,
          accuracy_m: accuracy,
          speed_mps: speed ?? undefined,
        });
        if (result.map_lat != null && result.map_lng != null) {
          setGpsPosition({
            lat: result.map_lat,
            lng: result.map_lng,
            mode: "gps",
            label: "GPS 当前位置",
          });
        }
        if (result.cell_id) {
          setGpsCellId(result.cell_id);
        }
        if (result.accepted && result.cell_id) {
          setUnlocked((prev) => new Set(prev).add(result.cell_id!));
          setMine((prev) => new Set(prev).add(result.cell_id!));
          if (result.stats) setChallenge((prev) => (prev ? { ...prev, stats: result.stats! } : prev));
          setPermissionHint("");
          setMessage(`定位正常，精度 ${Math.round(accuracy)} 米。`);
        } else {
          const reasonText =
            result.reason === "low_accuracy"
              ? "信号弱，暂不计入"
              : result.reason === "too_fast"
                ? "移动太快，暂不计入"
                : result.reason === "outside_area"
                  ? "你还不在挑战范围内"
                  : "当前位置暂不计入";
          setMessage(reasonText);
        }
      },
      (err) => {
        const explanation = explainGeoError(err);
        setMessage(explanation.message);
        setPermissionHint(explanation.hint);
        setTracking(false);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
  }

  function stopTracking() {
    if (watchRef.current !== null) {
      navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
    setTracking(false);
    setMessage("已暂停点亮。");
  }

  function resetSimulator(clearProgress = false) {
    if (!simInitialCellId) {
      setSimMessage("当前挑战还没有格子，无法模拟。");
      return;
    }
    setGpsPosition(null);
    setGpsCellId(null);
    setSimCellId(simInitialCellId);
    if (clearProgress) {
      setSimMine(new Set([simInitialCellId]));
    } else {
      setSimMine((prev) => new Set(prev).add(simInitialCellId));
    }
    setSimMessage(clearProgress ? "已回到原点，并清空本地模拟轨迹。" : "已回到挑战中心格。");
  }

  function moveSimulator(direction: SimDirection) {
    if (!simCellId) {
      resetSimulator();
      return;
    }
    const next = neighborInDirection(simCellId, direction, cellIdSet);
    if (!next) {
      setSimMessage("已经到挑战边界，这个方向没有可走的格子。");
      return;
    }
    setGpsPosition(null);
    setGpsCellId(null);
    setSimCellId(next);
    setSimMine((prev) => new Set(prev).add(next));
    const directionText =
      direction === "north"
        ? "上"
        : direction === "south"
          ? "下"
          : direction === "west"
            ? "左"
            : "右";
    setSimMessage(`已向${directionText}走 1 格，本地模拟点亮 ${simMine.size + (simMine.has(next) ? 0 : 1)} 格。`);
  }

  function copyLink() {
    const url = `${window.location.origin}${window.location.pathname}?challenge=${challengeId}`;
    navigator.clipboard?.writeText(url);
    setMessage("挑战链接已复制。");
  }

  if (!challenge) {
    return <section className="panel heroPanel">正在打开挑战...</section>;
  }

  const mineStatCount = desktopMode ? visibleMine.size : mine.size;
  const mineStatLabel = desktopMode ? "预览点亮" : "我的点亮";
  const challengeBody = (
    <>
      <div className="challengeHeader">
        <div>
          <span className="eyebrow">{challenge.place_name}</span>
          <h1>{challenge.name}</h1>
        </div>
        <button className="iconButton" onClick={copyLink} title="复制分享链接">
          <Copy size={18} />
        </button>
      </div>
      <ChallengeMap
        config={config}
        challenge={challenge}
        cells={cells}
        unlocked={unlocked}
        mine={visibleMine}
        currentPosition={mapPosition}
        currentCellId={mapCellId}
        className="playMap"
      />
      <div className="playHud">
        <div className="statBlock">
          <strong>{pct(challenge.stats.progress)}</strong>
          <span>团队进度</span>
        </div>
        <div className="statBlock">
          <strong>{mineStatCount}</strong>
          <span>{mineStatLabel}</span>
        </div>
        <div className="statBlock">
          <strong>{challenge.stats.participant_count}</strong>
          <span>参与者</span>
        </div>
      </div>
      <div className="controlDock">
        <div className="statusText">
          <Radio size={16} />
          <span>{message}</span>
        </div>
        {permissionHint ? <div className="permissionHint">{permissionHint}</div> : null}
        <div className="dockActions">
          {tracking ? (
            <button className="secondaryButton" onClick={stopTracking}>
              <Pause size={18} />
              暂停
            </button>
          ) : (
            <button className="primaryButton" onClick={startTracking}>
              <Play size={18} />
              开始点亮
            </button>
          )}
          <button className="secondaryButton" onClick={onBack}>
            <Compass size={18} />
            挑战列表
          </button>
          <button className="secondaryButton" onClick={() => load().catch((err) => setMessage(String(err)))}>
            <RotateCcw size={18} />
            刷新进度
          </button>
        </div>
      </div>
      <Leaderboard rows={leaderboard} participantId={participant?.id} />
    </>
  );

  return (
    <section className={`challengeLayout ${desktopMode ? "desktopSimulatorLayout" : ""}`}>
      {desktopMode ? (
        <>
          <div className="phonePreview">
            <div className="phoneChrome">
              <span />
              <strong>手机预览</strong>
            </div>
            <div className="phoneScreen">{challengeBody}</div>
          </div>
          <DesktopSimulatorPanel
            challenge={challenge}
            cells={cells}
            simCellId={simCellId}
            simMineCount={simMine.size}
            message={simMessage}
            onMove={moveSimulator}
            onReset={() => resetSimulator(false)}
            onClear={() => resetSimulator(true)}
            onCopy={copyLink}
          />
        </>
      ) : (
        challengeBody
      )}
    </section>
  );
}

function DesktopSimulatorPanel({
  challenge,
  cells,
  simCellId,
  simMineCount,
  message,
  onMove,
  onReset,
  onClear,
  onCopy,
}: {
  challenge: Challenge;
  cells: ChallengeCell[];
  simCellId: string;
  simMineCount: number;
  message: string;
  onMove: (direction: SimDirection) => void;
  onReset: () => void;
  onClear: () => void;
  onCopy: () => void;
}) {
  return (
    <aside className="panel simulatorPanel">
      <div className="simulatorTitle">
        <Smartphone size={19} />
        <div>
          <strong>桌面测试器</strong>
          <span>本地模拟，不进入排行榜。</span>
        </div>
      </div>
      <div className="simulatorStats">
        <div>
          <strong>{cells.length}</strong>
          <span>总格子</span>
        </div>
        <div>
          <strong>{simMineCount}</strong>
          <span>预览点亮</span>
        </div>
        <div>
          <strong>{pct(challenge.stats.progress)}</strong>
          <span>真实进度</span>
        </div>
      </div>
      <div className="simulatorStatus">
        <span>{message}</span>
        <code>{simCellId || "未进入格子"}</code>
      </div>
      <div className="dpad" aria-label="模拟移动方向">
        <button className="iconButton" onClick={() => onMove("north")} title="向上走一格">
          <ArrowUp size={20} />
        </button>
        <button className="iconButton" onClick={() => onMove("west")} title="向左走一格">
          <ArrowLeft size={20} />
        </button>
        <button className="iconButton dpadHome" onClick={onReset} title="回到中心格">
          <Home size={20} />
        </button>
        <button className="iconButton" onClick={() => onMove("east")} title="向右走一格">
          <ArrowRight size={20} />
        </button>
        <button className="iconButton" onClick={() => onMove("south")} title="向下走一格">
          <ArrowDown size={20} />
        </button>
      </div>
      <div className="simulatorActions">
        <button className="secondaryButton" onClick={onClear}>
          <RotateCcw size={18} />
          清空预览
        </button>
        <button className="secondaryButton" onClick={onCopy}>
          <Copy size={18} />
          复制链接
        </button>
      </div>
      <p>
        手机真实点亮仍使用 GPS；电脑方向键只验证格子边界、点亮反馈和页面布局。
      </p>
    </aside>
  );
}

function Leaderboard({
  rows,
  participantId,
}: {
  rows: LeaderboardRow[];
  participantId?: string;
}) {
  return (
    <aside className="panel leaderboardPanel">
      <h2>
        <Trophy size={18} />
        贡献榜
      </h2>
      {rows.length === 0 ? (
        <p>还没人点亮，来当第一个。</p>
      ) : (
        rows.map((row, index) => (
          <div key={row.id} className={`leaderRow ${row.id === participantId ? "mineRow" : ""}`}>
            <span>{index + 1}</span>
            <strong>{row.nickname}</strong>
            <em>{row.unlocked_cells} 格</em>
          </div>
        ))
      )}
    </aside>
  );
}

function AdminView() {
  const [summary, setSummary] = useState<any>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    api.adminSummary().then(setSummary).catch((err) => setMessage(String(err)));
  }, []);

  if (!summary) return <section className="panel heroPanel">正在加载后台...</section>;

  return (
    <section className="adminLayout">
      <div className="panel adminHero">
        <span className="eyebrow">运营后台</span>
        <h1>基础数据</h1>
        {message ? <div className="inlineError">{message}</div> : null}
        <div className="adminStats">
          {Object.entries(summary.totals).map(([key, value]) => (
            <div key={key} className="statBlock">
              <strong>{String(value)}</strong>
              <span>{key}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="panel">
        <h2>
          <BarChart3 size={18} />
          挑战列表
        </h2>
        {summary.challenges.map((challenge: Challenge) => (
          <div key={challenge.id} className="adminChallenge">
            <strong>{challenge.name}</strong>
            <span>
              {challenge.place_name} · {pct(challenge.stats.progress)} ·{" "}
              {challenge.stats.participant_count} 人
            </span>
          </div>
        ))}
      </div>
      <div className="panel">
        <h2>
          <Activity size={18} />
          点亮来源
        </h2>
        {summary.unlock_source_breakdown.length === 0 ? (
          <p>暂无点亮。</p>
        ) : (
          summary.unlock_source_breakdown.map((item: any) => (
            <div key={item.source} className="adminChallenge">
              <strong>{item.source === "gps" ? "GPS 真打卡" : item.source}</strong>
              <span>{item.count} 格</span>
            </div>
          ))
        )}
      </div>
      <div className="panel">
        <h2>
          <Activity size={18} />
          异常事件
        </h2>
        {summary.event_breakdown.length === 0 ? (
          <p>暂无异常。</p>
        ) : (
          summary.event_breakdown.map((item: any) => (
            <div key={item.reason} className="adminChallenge">
              <strong>{item.reason}</strong>
              <span>{item.count} 次</span>
            </div>
          ))
        )}
      </div>
      <div className="panel adminWidePanel">
        <h2>
          <BarChart3 size={18} />
          最近点亮
        </h2>
        {summary.recent_unlocks.length === 0 ? (
          <p>暂无点亮。</p>
        ) : (
          summary.recent_unlocks.map((item: any) => (
            <div key={`${item.challenge_id}-${item.nickname}-${item.created_at}`} className="adminChallenge">
              <strong>
                {item.source === "gps" ? "GPS" : item.source} · {item.nickname}
              </strong>
              <span>
                {item.challenge_name} ·{" "}
                {item.accuracy_m == null ? "无精度" : `精度 ${Math.round(item.accuracy_m)} 米`}
              </span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
