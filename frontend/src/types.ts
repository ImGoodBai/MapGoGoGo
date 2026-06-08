export type Participant = {
  id: string;
  nickname: string;
  created_at: string;
  updated_at: string;
};

export type ChallengeStats = {
  total_cells: number;
  unlocked_cells: number;
  participant_count: number;
  progress: number;
};

export type Challenge = {
  id: string;
  name: string;
  description: string;
  place_name: string;
  center_lat: number;
  center_lng: number;
  radius_m: number;
  h3_resolution: number;
  status: "active" | "paused" | "closed";
  starts_at: string;
  ends_at: string;
  created_by: string;
  created_at: string;
  stats: ChallengeStats;
};

export type ChallengeCell = {
  cell_id: string;
  lat: number;
  lng: number;
};

export type LeaderboardRow = {
  id: string;
  nickname: string;
  unlocked_cells: number;
  last_unlocked_at: string | null;
};

export type AppConfig = {
  has_amap: boolean;
  amap_key: string;
  amap_security_code: string;
  max_accuracy_m: number;
  max_speed_mps: number;
};
