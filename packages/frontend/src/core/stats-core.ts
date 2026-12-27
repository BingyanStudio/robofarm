// 纯对局统计计算 (无 DOM/Canvas 依赖, 可在非浏览器环境测试与复用)。
import { replayEvents, ReplayFile } from '@robofarm/shared';
import type { GameEvent, SnapshotState } from '@robofarm/shared';

export interface GameStats {
  /** 各玩家每回合金钱 (index 0 = 己方/单人) */
  moneySeries: number[][];
  /** 金钱曲线横轴 (回合号, 与 moneySeries 对齐) */
  turns: number[];
  /** 各玩家种植总数 */
  planted: number[];
  /** 各玩家最终存活无人机数 */
  droneCounts: number[];
  /** 各玩家按作物类型种植数 */
  cropsByType: Record<string, number>[];
  /** 各玩家按作物类型的收益贡献金额 (收获 value 之和) */
  moneyByCrop: Record<string, number>[];
  /** 玩家名称 (图例) */
  playerNames: string[];
  /** 最大回合数 */
  maxTurns: number;
}

/** 从事件流计算统计 (本地运行或 replayEvents 产物) */
export function statsFromEvents(events: GameEvent[], playerNames: string[]): GameStats {
  const n = Math.max(playerNames.length, 1);
  const moneySeries: number[][] = [];
  const cropsByType: Record<string, number>[] = [];
  const moneyByCrop: Record<string, number>[] = [];
  const planted = new Array(n).fill(0) as number[];
  const droneCounts = new Array(n).fill(0) as number[];
  for (let i = 0; i < n; i++) {
    moneySeries.push([]);
    cropsByType.push({});
    moneyByCrop.push({});
  }
  // plant 事件只带全局无人机 id, 从快照收集 无人机→玩家 映射
  const dronePlayer = new Map<number, number>();
  /** 上一份快照: pos -> crop type (用于把 harvest 事件关联到作物类型) */
  let lastCrops = new Map<string, string>();
  const turns: number[] = [];
  let maxTurns = 0;
  for (const e of events) {
    if (e.type === 'snapshot') {
      maxTurns = e.state.maxTurns;
      droneCounts.fill(0);
      for (const d of e.state.drones) {
        dronePlayer.set(d.id, d.player);
        if (d.player >= 0 && d.player < n) droneCounts[d.player]++;
      }
      turns.push(e.state.turn);
      for (let i = 0; i < n; i++) {
        const p = e.state.players.find((pl) => pl.id === i);
        moneySeries[i].push(p ? p.money : 0);
      }
      // 记录每个格子的作物类型 (绝对坐标)
      const next = new Map<string, string>();
      for (let y = 0; y < e.state.map.length; y++) {
        const row = e.state.map[y];
        if (!row) continue;
        for (let x = 0; x < row.length; x++) {
          const c = row[x]?.crop;
          if (c) next.set(`${x},${y}`, c.type);
        }
      }
      lastCrops = next;
    } else if (e.type === 'plant') {
      const pi = Math.min(Math.max(dronePlayer.get(e.drone) ?? 0, 0), n - 1);
      planted[pi]++;
      cropsByType[pi][e.crop] = (cropsByType[pi][e.crop] ?? 0) + 1;
    } else if (e.type === 'harvest') {
      // 收获收益按作物类型累计 (用上一份快照里该格的作物类型)
      const pi = Math.min(Math.max(dronePlayer.get(e.drone) ?? 0, 0), n - 1);
      const crop = lastCrops.get(`${e.pos[0]},${e.pos[1]}`);
      if (crop) moneyByCrop[pi][crop] = (moneyByCrop[pi][crop] ?? 0) + e.value;
    }
  }
  return {
    moneySeries,
    turns,
    planted,
    droneCounts,
    cropsByType,
    moneyByCrop,
    playerNames,
    maxTurns,
  };
}

/** 从回放文件计算统计 (服务器验证 / 历史记录用; 回放会确定性重放一遍引擎) */
export async function statsFromReplay(file: unknown): Promise<GameStats | null> {
  const d = file as Partial<ReplayFile> | null;
  if (!d || !d.mode || !Array.isArray(d.rounds)) return null;
  const players = Array.isArray(d.players) && d.players.length > 0 ? d.players : ['玩家'];
  const events = await replayEvents(d as ReplayFile);
  return statsFromEvents(events, players);
}

/** Find the snapshot with the most planted crops (used for share posters). */
export function richestSnapshot(events: GameEvent[]): SnapshotState | null {
  let best: SnapshotState | null = null;
  let bestCount = -1;
  for (const e of events) {
    if (e.type !== 'snapshot') continue;
    let count = 0;
    for (const row of e.state.map) for (const t of row) if (t.crop) count++;
    if (count > bestCount) {
      bestCount = count;
      best = e.state;
    }
  }
  return best;
}

/** Replay-file variant of richestSnapshot. */
export async function richestSnapshotFromReplay(file: unknown): Promise<SnapshotState | null> {
  const d = file as Partial<ReplayFile> | null;
  if (!d || !d.mode || !Array.isArray(d.rounds)) return null;
  const events = await replayEvents(d as ReplayFile);
  return richestSnapshot(events);
}
