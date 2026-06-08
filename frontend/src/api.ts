import type {
  AppConfig,
  Challenge,
  ChallengeCell,
  LeaderboardRow,
  Participant,
} from "./types";

const jsonHeaders = { "Content-Type": "application/json" };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    ...init,
    headers: {
      ...(init?.body ? jsonHeaders : {}),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Request failed: ${res.status}`);
  }
  return (await res.json()) as T;
}

export const api = {
  config: () => request<AppConfig>("/api/config"),
  convertGeo: (payload: { lat: number; lng: number }) =>
    request<{ lat: number; lng: number; map_lat: number; map_lng: number }>(
      "/api/geo/convert",
      { method: "POST", body: JSON.stringify(payload) }
    ),
  me: () => request<{ participant: Participant }>("/api/me"),
  updateMe: (nickname: string) =>
    request<{ participant: Participant }>("/api/me", {
      method: "POST",
      body: JSON.stringify({ nickname }),
    }),
  listChallenges: () => request<{ challenges: Challenge[] }>("/api/challenges"),
  createChallenge: (payload: {
    name: string;
    description?: string;
    place_name: string;
    center_lat: number;
    center_lng: number;
    radius_m: number;
    duration_hours: number;
    h3_resolution: number;
  }) =>
    request<{ challenge: Challenge }>("/api/challenges", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getChallenge: (id: string) =>
    request<{
      challenge: Challenge;
      cells: ChallengeCell[];
      unlocked: { cell_id: string }[];
      mine: { cell_id: string }[];
      participant: Participant;
    }>(`/api/challenges/${id}`),
  leaderboard: (id: string) =>
    request<{ leaderboard: LeaderboardRow[] }>(
      `/api/challenges/${id}/leaderboard`
    ),
  unlock: (
    id: string,
    payload: {
      cell_ids: string[];
      source: string;
      accuracy_m?: number;
      speed_mps?: number;
    }
  ) =>
    request<{ inserted: number; rejected: string[]; stats: Challenge["stats"] }>(
      `/api/challenges/${id}/unlock`,
      { method: "POST", body: JSON.stringify(payload) }
    ),
  submitPosition: (
    id: string,
    payload: { lat: number; lng: number; accuracy_m?: number; speed_mps?: number }
  ) =>
    request<{
      accepted: boolean;
      inserted?: number;
      cell_id?: string;
      map_lat?: number;
      map_lng?: number;
      reason?: string;
      stats?: Challenge["stats"];
    }>(`/api/challenges/${id}/position`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  adminSummary: () =>
    request<{
      totals: Record<string, number>;
      challenges: Challenge[];
      event_breakdown: { reason: string; count: number }[];
      unlock_source_breakdown: { source: string; count: number }[];
      recent_unlocks: {
        challenge_id: string;
        challenge_name: string;
        nickname: string;
        source: string;
        accuracy_m: number | null;
        speed_mps: number | null;
        created_at: string;
      }[];
    }>("/api/admin/summary"),
};
