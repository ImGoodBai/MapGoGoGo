import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BarChart3,
  Compass,
  Flag,
  Github,
  Home,
  Info,
  LocateFixed,
  MapPin,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Share2,
  Smartphone,
  Trophy,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { latLngToCell } from "h3-js";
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
type ChallengePanel = "stats" | "board";

const defaultPlace: SelectedPlace = {
  name: "",
  lat: 39.9042,
  lng: 116.4074,
  source: "map",
};

const earthRadiusM = 6_371_000;

function pct(value: number) {
  const percent = value * 100;
  if (percent > 0 && percent < 1) {
    return `${percent.toFixed(1)}%`;
  }
  return `${Math.round(percent)}%`;
}

function challengeShareUrl(challengeId: string) {
  return `${window.location.origin}${window.location.pathname}?challenge=${challengeId}`;
}

function challengeShareText(challenge: Challenge) {
  return [
    `我正在参加「${challenge.name}」点亮挑战`,
    `地点：${challenge.place_name}`,
    `当前团队进度：${pct(challenge.stats.progress)}，${challenge.stats.participant_count} 人参与`,
    challengeShareUrl(challenge.id),
  ].join("\n");
}

async function copyText(text: string) {
  if (navigator.clipboard?.writeText && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Continue to the textarea fallback below.
    }
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, text.length);
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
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

function safeLatLngToCell(lat: number, lng: number, resolution: number) {
  try {
    return latLngToCell(lat, lng, resolution);
  } catch {
    return "";
  }
}

function moveByMeters(
  point: { lat: number; lng: number },
  direction: SimDirection,
  meters: number,
  rotationDeg = 0
) {
  const jitter = Math.min(3, meters * 0.08);
  const jitterNorth = (Math.random() * 2 - 1) * jitter;
  const jitterEast = (Math.random() * 2 - 1) * jitter;
  const screenNorth = direction === "north" ? meters : direction === "south" ? -meters : 0;
  const screenEast = direction === "east" ? meters : direction === "west" ? -meters : 0;
  const rotationRad = (rotationDeg * Math.PI) / 180;
  const northMeters =
    screenNorth * Math.cos(rotationRad) + screenEast * Math.sin(rotationRad) + jitterNorth;
  const eastMeters =
    screenEast * Math.cos(rotationRad) - screenNorth * Math.sin(rotationRad) + jitterEast;
  const lat = point.lat + (northMeters / earthRadiusM) * (180 / Math.PI);
  const lng =
    point.lng +
    (eastMeters / (earthRadiusM * Math.cos((point.lat * Math.PI) / 180))) *
      (180 / Math.PI);
  return { lat, lng };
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
  const challengePage = view === "challenge";

  return (
    <main className={`appShell ${challengePage ? "challengeShell" : ""}`}>
      {!challengePage ? (
        <header className="topBar">
          <button className="brand" onClick={() => setView("home")}>
            <span className="brandMark">
              <Compass size={19} />
            </span>
            <span>
              <strong>点亮挑战 (MapGoGoGo)</strong>
              <small>勾选地图区域，一起点亮</small>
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
              管理
            </button>
            <a
              className="repoLink"
              href="https://github.com/ImGoodBai/MapGoGoGo"
              target="_blank"
              rel="noreferrer"
              title="GitHub 项目主页"
            >
              <Github size={16} />
              <span>GitHub</span>
            </a>
          </nav>
        </header>
      ) : null}

      {!challengePage && error ? <div className="banner errorBanner">{error}</div> : null}
      {!challengePage && config && !config.has_amap ? (
        <div className="banner">
          高德 Key 未配置，当前使用模拟地图模式。业务流程可完整测试，真实地图需配置
          <code>AMAP_KEY</code> 和 <code>AMAP_SECURITY_CODE</code>。
        </div>
      ) : null}
      {!challengePage && isWeChat() ? (
        <div className="banner">
          当前在微信内打开。正式点亮建议点右上角，选择在系统浏览器打开。
        </div>
      ) : null}
      {!challengePage && !isMobile() ? (
        <div className="banner">
          桌面端适合创建和查看。真实 GPS 点亮请用手机系统浏览器打开。
        </div>
      ) : null}

      {challengePage && error ? <div className="challengeFatal">{error}</div> : null}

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
  const [shareMessage, setShareMessage] = useState("");
  const [shareFallbackText, setShareFallbackText] = useState("");

  async function shareChallenge(challenge: Challenge) {
    const text = challengeShareText(challenge);
    const copied = await copyText(text);
    setShareMessage(copied ? "分享文案已复制。" : "复制失败，可手动复制下面的文案。");
    setShareFallbackText(copied ? "" : text);
  }

  return (
    <section className="contentGrid">
      <div className="panel heroPanel">
        <span className="eyebrow">点亮城市</span>
        <h1>勾选一个地图区域，让大家一起来点亮。</h1>
        <p>
          选择学校、公园、街区或任意地点，生成一个可分享的地图挑战。参与者在范围内走动，经过的区域会被点亮。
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
        {shareMessage ? <div className="inlineNotice">{shareMessage}</div> : null}
        {shareFallbackText ? <pre className="shareFallbackText">{shareFallbackText}</pre> : null}
        {challenges.length === 0 ? (
          <div className="panel emptyPanel">
            <MapPin />
            <strong>还没有挑战</strong>
            <span>现在可以发起第一个地图挑战。</span>
          </div>
        ) : (
          challenges.map((challenge) => (
            <article
              key={challenge.id}
              className="challengeCard"
            >
              <button className="challengeCardMain" onClick={() => onOpen(challenge.id)}>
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
              <button
                className="cardShareButton"
                onClick={() => shareChallenge(challenge)}
                title="复制分享文案"
                type="button"
              >
                <Share2 size={17} />
              </button>
            </article>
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
  const [resolution, setResolution] = useState(11);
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
          格子大小
          <select value={resolution} onChange={(e) => setResolution(Number(e.target.value))}>
            <option value={11}>约 30 米，默认</option>
            <option value={10}>约 75 米，定位容错更强</option>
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
        selectedRadiusM={radius}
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
  const [activePanel, setActivePanel] = useState<ChallengePanel | null>(null);
  const [simPosition, setSimPosition] = useState<{ lat: number; lng: number } | null>(null);
  const [simMine, setSimMine] = useState<Set<string>>(new Set());
  const [simStepM, setSimStepM] = useState(30);
  const [mapRotationDeg, setMapRotationDeg] = useState(0);
  const [simMessage, setSimMessage] = useState("每步按经纬度移动，默认 30 米。");
  const [shareNotice, setShareNotice] = useState("");
  const [shareFallbackText, setShareFallbackText] = useState("");
  const watchRef = useRef<number | null>(null);
  const cellIdSet = useMemo(() => new Set(cells.map((cell) => cell.cell_id)), [cells]);
  const cellKey = useMemo(() => cells.map((cell) => cell.cell_id).join("|"), [cells]);
  const simCellId = useMemo(() => {
    if (!challenge || !simPosition) return "";
    return safeLatLngToCell(simPosition.lat, simPosition.lng, challenge.h3_resolution);
  }, [challenge, simPosition]);
  const simCellInside = Boolean(simCellId && cellIdSet.has(simCellId));
  const visibleMine = useMemo(() => {
    if (!desktopMode) return mine;
    return simMine;
  }, [desktopMode, mine, simMine]);
  const simulatorPosition = useMemo<MapPosition | null>(() => {
    if (!desktopMode || !simPosition) return null;
    return {
      lat: simPosition.lat,
      lng: simPosition.lng,
      mode: "simulator",
      label: "本地模拟位置",
    };
  }, [desktopMode, simPosition]);
  const mapPosition = simulatorPosition || gpsPosition;
  const mapCellId = simulatorPosition ? (simCellInside ? simCellId : null) : gpsCellId;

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
    setActivePanel(null);
    setSimPosition(null);
    setSimMine(new Set());
    setMapRotationDeg(0);
    setSimMessage("每步按经纬度移动，默认 30 米。");
    setShareNotice("");
    setShareFallbackText("");
  }, [challengeId]);

  useEffect(() => {
    const updateDesktopMode = () => setDesktopMode(isDesktopSimulatorLayout());
    window.addEventListener("resize", updateDesktopMode);
    return () => window.removeEventListener("resize", updateDesktopMode);
  }, []);

  useEffect(() => {
    if (!challenge || cells.length === 0) return;
    const center = { lat: challenge.center_lat, lng: challenge.center_lng };
    const centerCellId = safeLatLngToCell(
      center.lat,
      center.lng,
      challenge.h3_resolution
    );
    setSimPosition((prev) => prev || center);
    setSimMine((prev) => {
      const kept = [...prev].filter((cellId) => cellIdSet.has(cellId));
      if (kept.length > 0) return new Set(kept);
      return centerCellId && cellIdSet.has(centerCellId) ? new Set([centerCellId]) : new Set();
    });
  }, [challenge, cells.length, cellKey]);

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
    if (!challenge) {
      setSimMessage("当前挑战还没有格子，无法模拟。");
      return;
    }
    const center = { lat: challenge.center_lat, lng: challenge.center_lng };
    const centerCellId = safeLatLngToCell(
      center.lat,
      center.lng,
      challenge.h3_resolution
    );
    const centerInside = Boolean(centerCellId && cellIdSet.has(centerCellId));
    setGpsPosition(null);
    setGpsCellId(null);
    setSimPosition(center);
    if (clearProgress) {
      setSimMine(centerInside ? new Set([centerCellId]) : new Set());
    } else {
      setSimMine((prev) => {
        const next = new Set([...prev].filter((cellId) => cellIdSet.has(cellId)));
        if (centerInside) next.add(centerCellId);
        return next;
      });
    }
    setSimMessage(clearProgress ? "已回到挑战中心，并清空本地模拟轨迹。" : "已回到挑战中心。");
  }

  function moveSimulator(direction: SimDirection) {
    if (!challenge) {
      setSimMessage("当前挑战还没有加载完成。");
      return;
    }
    const current = simPosition || {
      lat: challenge.center_lat,
      lng: challenge.center_lng,
    };
    if (!simPosition) {
      resetSimulator();
    }
    const step = Math.max(1, Math.min(500, Math.round(simStepM || 30)));
    const next = moveByMeters(current, direction, step, mapRotationDeg);
    const nextCellId = safeLatLngToCell(next.lat, next.lng, challenge.h3_resolution);
    const inside = Boolean(nextCellId && cellIdSet.has(nextCellId));
    setGpsPosition(null);
    setGpsCellId(null);
    setSimPosition(next);
    if (inside) {
      setSimMine((prev) => new Set(prev).add(nextCellId));
    }
    const directionText =
      direction === "north"
        ? "北"
        : direction === "south"
          ? "南"
          : direction === "west"
            ? "西"
            : "东";
    setSimMessage(
      `已向${directionText}移动约 ${step} 米，${inside ? "已进入挑战格。" : "当前位置在挑战范围外，不点亮。"}`
    );
  }

  async function shareChallenge() {
    if (!challenge) return;
    const text = challengeShareText(challenge);
    const copied = await copyText(text);
    setShareNotice(copied ? "分享文案已复制。" : "复制失败，可手动复制下面的文案。");
    setShareFallbackText(copied ? "" : text);
  }

  if (!challenge) {
    return <section className="panel heroPanel">正在打开挑战...</section>;
  }

  const mineStatCount = desktopMode ? visibleMine.size : mine.size;
  const mineStatLabel = desktopMode ? "预览点亮" : "我的点亮";
  const playStatusLabel = permissionHint
    ? "定位需要处理"
    : tracking
      ? "点亮中"
      : message.includes("已暂停")
        ? "已暂停"
        : "未开始";
  const displayTotalCells = desktopMode ? cells.length : challenge.stats.total_cells;
  const displayUnlockedCells = desktopMode ? visibleMine.size : challenge.stats.unlocked_cells;
  const displayProgress = displayTotalCells ? displayUnlockedCells / displayTotalCells : 0;
  const progressText = pct(desktopMode ? displayProgress : challenge.stats.progress);
  const progressLabel = desktopMode ? "预览进度" : "团队进度";
  const unlockedLabel = desktopMode ? "预览点亮" : "已点亮";
  const remainingCells = Math.max(0, displayTotalCells - displayUnlockedCells);
  const refreshProgress = () => load().catch((err) => setMessage(String(err)));
  const tabs = [
    { key: "stats" as const, label: "数据", icon: BarChart3 },
    { key: "board" as const, label: "挑战榜", icon: Trophy },
  ];
  const challengeBody = (
    <div className="playStage">
      <ChallengeMap
        config={config}
        challenge={challenge}
        cells={cells}
        unlocked={unlocked}
        mine={visibleMine}
        currentPosition={mapPosition}
        currentCellId={mapCellId}
        rotationDeg={mapRotationDeg}
        className="playMap"
      />
      <div className="playTopBar">
        <button className="mapIconButton" onClick={onBack} title="返回">
          <ArrowLeft size={18} />
        </button>
        <div className="playTitle">
          <strong>{challenge.name}</strong>
        </div>
        <div className="playActions">
          <button
            className={`mapIconButton ${activePanel ? "activeInfo" : ""}`}
            onClick={() => setActivePanel((value) => (value ? null : "stats"))}
            title="挑战信息"
          >
            <Info size={18} />
          </button>
          {tracking ? (
            <button className="mapIconButton trackingOn" onClick={stopTracking} title="暂停点亮">
              <Pause size={18} />
            </button>
          ) : (
            <button className="mapIconButton trackingOff" onClick={startTracking} title="开始点亮">
              <Play size={18} />
            </button>
          )}
          <button className="mapIconButton" onClick={refreshProgress} title="刷新进度">
            <RotateCcw size={18} />
          </button>
          <button className="mapIconButton" onClick={shareChallenge} title="复制分享文案">
            <Share2 size={18} />
          </button>
        </div>
      </div>
      <div className={`playStatusChip ${permissionHint ? "warning" : ""}`}>
        <Radio size={15} />
        <span>{playStatusLabel}</span>
      </div>
      <div className="playProgressPill" aria-label={progressLabel}>
        <strong>{progressText}</strong>
      </div>
      {shareNotice ? (
        <div className="playShareNotice">
          <div className="playShareNoticeHeader">
            <span>{shareNotice}</span>
            <button
              className="mapIconButton"
              onClick={() => {
                setShareNotice("");
                setShareFallbackText("");
              }}
              title="关闭分享提示"
              type="button"
            >
              <X size={17} />
            </button>
          </div>
          {shareFallbackText ? <pre>{shareFallbackText}</pre> : null}
        </div>
      ) : null}
      {activePanel ? (
        <div className="playSheet">
          <header>
            <div>
              <span>{activePanel === "stats" ? "挑战数据" : "挑战榜"}</span>
              <strong>
                {activePanel === "stats"
                  ? `${displayUnlockedCells}/${displayTotalCells} 格`
                  : `${leaderboard.length} 人参与`}
              </strong>
            </div>
            <button className="mapIconButton" onClick={() => setActivePanel(null)} title="收起">
              <ArrowDown size={18} />
            </button>
          </header>
          <div className="playSheetTabs" role="tablist" aria-label="挑战信息切换">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const selected = activePanel === tab.key;
              return (
                <button
                  key={tab.key}
                  className={selected ? "selected" : ""}
                  onClick={() => setActivePanel(tab.key)}
                  role="tab"
                  aria-selected={selected}
                >
                  <Icon size={15} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
          {activePanel === "stats" ? (
            <>
              <div className="sheetStats">
                <div>
                  <strong>{progressText}</strong>
                  <span>{progressLabel}</span>
                </div>
                <div>
                  <strong>{displayUnlockedCells}</strong>
                  <span>{unlockedLabel}</span>
                </div>
                <div>
                  <strong>{remainingCells}</strong>
                  <span>未点亮</span>
                </div>
                <div>
                  <strong>{mineStatCount}</strong>
                  <span>{mineStatLabel}</span>
                </div>
                <div>
                  <strong>{challenge.stats.participant_count}</strong>
                  <span>参与者</span>
                </div>
                <div>
                  <strong>{challenge.radius_m}m</strong>
                  <span>范围半径</span>
                </div>
              </div>
              <div className="helpBox">
                <strong>怎么点亮</strong>
                <span>点右上角开始按钮后保持页面在前台，走到遮罩区域内，经过的格子会逐步露出地图。</span>
                <span>Safari 没弹定位授权时，到 iPhone 设置里的隐私与安全性、定位服务，确认 Safari 网站允许定位。</span>
                <span>Android 请确认浏览器位置权限和系统定位已开启，弱网或室内漂移时可能暂不计入。</span>
                {permissionHint ? <em>{permissionHint}</em> : null}
                <small>{message}</small>
              </div>
            </>
          ) : (
            <Leaderboard rows={leaderboard} participantId={participant?.id} showTitle={false} />
          )}
        </div>
      ) : null}
    </div>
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
            simPosition={simPosition}
            simCellInside={simCellInside}
            simMineCount={simMine.size}
            stepM={simStepM}
            rotationDeg={mapRotationDeg}
            message={simMessage}
            onMove={moveSimulator}
            onStepChange={setSimStepM}
            onRotationChange={setMapRotationDeg}
            onReset={() => resetSimulator(false)}
            onClear={() => resetSimulator(true)}
            onCopy={shareChallenge}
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
  simPosition,
  simCellInside,
  simMineCount,
  stepM,
  rotationDeg,
  message,
  onMove,
  onStepChange,
  onRotationChange,
  onReset,
  onClear,
  onCopy,
}: {
  challenge: Challenge;
  cells: ChallengeCell[];
  simCellId: string;
  simPosition: { lat: number; lng: number } | null;
  simCellInside: boolean;
  simMineCount: number;
  stepM: number;
  rotationDeg: number;
  message: string;
  onMove: (direction: SimDirection) => void;
  onStepChange: (meters: number) => void;
  onRotationChange: (degrees: number) => void;
  onReset: () => void;
  onClear: () => void;
  onCopy: () => void;
}) {
  const previewProgress = cells.length ? simMineCount / cells.length : 0;

  return (
    <aside className="panel simulatorPanel">
      <div className="simulatorTitle">
        <Smartphone size={19} />
        <div>
          <strong>桌面测试器</strong>
          <span>本地预览，不保存到挑战榜。</span>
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
          <strong>{pct(previewProgress)}</strong>
          <span>预览进度</span>
        </div>
      </div>
      <div className="simulatorStatus">
        <span>{message}</span>
        <code>{simCellInside ? simCellId : simCellId ? "范围外" : "未进入格子"}</code>
      </div>
      <label className="simStepField">
        每步距离
        <span>
          <input
            type="number"
            min={1}
            max={500}
            step={1}
            value={stepM}
            onChange={(event) => onStepChange(Number(event.target.value))}
          />
          米
        </span>
      </label>
      <label className="simStepField">
        地图旋转
        <span>
          <input
            type="number"
            min={-180}
            max={180}
            step={1}
            value={rotationDeg}
            onChange={(event) => onRotationChange(Number(event.target.value))}
          />
          度
        </span>
      </label>
      <div className="simPositionReadout">
        <span>当前位置</span>
        <strong>
          {simPosition
            ? `${simPosition.lat.toFixed(6)}, ${simPosition.lng.toFixed(6)}`
            : `${challenge.center_lat.toFixed(6)}, ${challenge.center_lng.toFixed(6)}`}
        </strong>
      </div>
      <div className="dpad" aria-label="模拟移动方向">
        <button className="iconButton" onClick={() => onMove("north")} title="向北移动">
          <ArrowUp size={20} />
        </button>
        <button className="iconButton" onClick={() => onMove("west")} title="向西移动">
          <ArrowLeft size={20} />
        </button>
        <button className="iconButton dpadHome" onClick={onReset} title="回到挑战中心">
          <Home size={20} />
        </button>
        <button className="iconButton" onClick={() => onMove("east")} title="向东移动">
          <ArrowRight size={20} />
        </button>
        <button className="iconButton" onClick={() => onMove("south")} title="向南移动">
          <ArrowDown size={20} />
        </button>
      </div>
      <div className="simulatorActions">
        <button className="secondaryButton" onClick={onClear}>
          <RotateCcw size={18} />
          清空预览
        </button>
        <button className="secondaryButton" onClick={onCopy}>
          <Share2 size={18} />
          复制分享
        </button>
      </div>
      <div className="simulatorTips">
        <span>本地模拟刷新会清空，只用于预览地图点亮效果。</span>
        <span>真实体验请用手机系统浏览器打开挑战链接，手机 GPS 点亮会保存到服务器。</span>
      </div>
    </aside>
  );
}

function Leaderboard({
  rows,
  participantId,
  showTitle = true,
}: {
  rows: LeaderboardRow[];
  participantId?: string;
  showTitle?: boolean;
}) {
  return (
    <aside className="leaderboardPanel">
      {showTitle ? (
        <h2>
          <Trophy size={18} />
          挑战榜
        </h2>
      ) : null}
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
