// 个人信息页数据聚合: 用户资料、各单人挑战成绩/奖牌与当前/历史赛期、多人战绩。
import {
  SINGLE_CHALLENGE,
  medalForRank,
  type ProfileChallengeEntry,
  type ProfileChallengeHistoryEntry,
  type ProfileMedal,
  type ProfileResponse,
} from '@robofarm/shared';
import type { AuthUser } from '../auth';
import {
  findActiveLimitedChallenge,
  getCombatCode,
  getSingleBest,
  listSingleChallengeRecords,
  singleRankForScore,
} from '../db';

const ALL_TIME_SEASON = 'all-time';

function toMedal(value: string | null): ProfileMedal | null {
  return value === 'gold' || value === 'silver' || value === 'bronze' ? value : null;
}

export function getProfile(user: AuthUser): ProfileResponse {
  const challengeId = SINGLE_CHALLENGE.id;
  const best = getSingleBest(user.id, challengeId, ALL_TIME_SEASON);
  const current = best
    ? (() => {
        const rank = singleRankForScore(best.bestScore, challengeId, ALL_TIME_SEASON);
        return {
          seasonId: ALL_TIME_SEASON,
          bestScore: best.bestScore,
          rank,
          medal: medalForRank(rank),
          submissions: best.submissions,
          updatedAt: best.updatedAt,
        };
      })()
    : null;

  const challenges = new Map<string, ProfileChallengeEntry>();
  challenges.set(challengeId, {
    id: challengeId,
    title: SINGLE_CHALLENGE.name,
    kind: 'classic',
    current,
    history: [],
  });
  // 限时挑战 (每周挑战 / 特殊活动共用)
  const activeLimited = findActiveLimitedChallenge(Date.now(), true);
  let limitedCurrent = null;
  if (activeLimited) {
    const limitedBest = getSingleBest(user.id, 'limited', activeLimited.id);
    if (limitedBest) {
      const rank = singleRankForScore(limitedBest.bestScore, 'limited', activeLimited.id);
      limitedCurrent = {
        seasonId: activeLimited.id,
        bestScore: limitedBest.bestScore,
        rank,
        medal: medalForRank(rank),
        submissions: limitedBest.submissions,
        updatedAt: limitedBest.updatedAt,
      };
    }
  }
  challenges.set('limited', {
    id: 'limited',
    title: '限时挑战',
    kind: 'limited',
    current: limitedCurrent,
    history: [],
  });

  for (const row of listSingleChallengeRecords(user.id)) {
    let entry = challenges.get(row.challenge_id);
    if (!entry) {
      entry = {
        id: row.challenge_id,
        title: row.title,
        kind: row.kind,
        current: null,
        history: [],
      };
      challenges.set(row.challenge_id, entry);
    }
    const history: ProfileChallengeHistoryEntry = {
      seasonId: row.season_id,
      label: `${row.title} · ${row.label}`,
      bestScore: row.best_score,
      rank: row.rank,
      medal: toMedal(row.medal),
      submissions: row.submissions,
      updatedAt: row.finalized_at,
      ...(row.period_start != null && row.period_end != null
        ? { period: { start: row.period_start, end: row.period_end } }
        : {}),
      finalizedAt: row.finalized_at,
    };
    entry.history.push(history);
  }

  const combat = getCombatCode(user.id);
  const wins = combat?.wins ?? 0;
  const losses = combat?.losses ?? 0;
  const total = wins + losses;

  return {
    user: {
      id: user.id,
      name: user.name,
      avatar: user.avatar,
      dev: user.dev,
    },
    single: { challenges: [...challenges.values()] },
    combat: {
      wins,
      losses,
      total,
      winRate: total > 0 ? wins / total : null,
    },
  };
}
