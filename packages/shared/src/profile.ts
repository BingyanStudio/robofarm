// 个人信息页共用的数据结构 (前端、后端与 API 文档共用)。
export type ProfileMedal = 'gold' | 'silver' | 'bronze';

export interface ProfileUser {
  id: number;
  name: string;
  avatar: string | null;
  dev: boolean;
}

export interface ProfileChallengePeriod {
  start: number;
  end: number;
}

export interface ProfileChallengeResult {
  seasonId: string;
  bestScore: number;
  rank: number | null;
  medal: ProfileMedal | null;
  submissions: number;
  updatedAt: number;
}

export interface ProfileChallengeHistoryEntry extends ProfileChallengeResult {
  /** 赛期显示名, 例如 "2026 第 12 周" */
  label: string;
  period?: ProfileChallengePeriod;
  finalizedAt?: number;
}

export interface ProfileChallengeEntry {
  id: string;
  title: string;
  /** 预留模式类型: classic / weekly / event ... */
  kind: string;
  /** 当前进行中的成绩; 无成绩或赛期未开始时为 null */
  current: ProfileChallengeResult | null;
  /** 已结束赛期的过往成绩与奖牌 (未来每周挑战等模式使用) */
  history: ProfileChallengeHistoryEntry[];
}

export interface ProfileSingleSummary {
  challenges: ProfileChallengeEntry[];
}

export interface ProfileCombatSummary {
  wins: number;
  losses: number;
  total: number;
  /** 0..1; 没有对局时为 null */
  winRate: number | null;
}

export interface ProfileResponse {
  user: ProfileUser;
  single: ProfileSingleSummary;
  combat: ProfileCombatSummary;
}

/** 排行榜名次 → 奖牌 (前三名) */
export function medalForRank(rank: number | null | undefined): ProfileMedal | null {
  if (rank === 1) return 'gold';
  if (rank === 2) return 'silver';
  if (rank === 3) return 'bronze';
  return null;
}
