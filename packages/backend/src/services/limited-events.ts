// 特殊活动自动导入: 扫描 events/ 目录中的 JSON 文件, 校验并同步到数据库。
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DEFAULT_MAX_TURNS,
  isWeatherType,
  type LimitedChallengeSnapshot,
  type WeatherType,
} from '@robofarm/shared';
import {
  cancelLimitedChallenge,
  findSpecialOverlap,
  getLimitedChallengeById,
  listLimitedChallenges,
  upsertLimitedChallenge,
} from '../db';
import { cancelCoveredWeeklyBySpecial } from './limited-challenges';
import { WEEK_MS, formatLocalDateTime, isWeeklyBoundary, weeklyTimezone } from './limited-time';

// 必须在后端 chdir 到临时工作目录前记录启动目录
const START_CWD = process.cwd();
const SCAN_INTERVAL_MS = 10_000;

const stamp = () => new Date().toISOString();
const log = (msg: string) => console.log(`[${stamp()}] [limited][events] ${msg}`);
const warn = (msg: string) => console.warn(`[${stamp()}] [limited][events] ${msg}`);

export function limitedEventsDir(): string {
  const env = process.env.EVENTS_DIR?.trim();
  return env ? resolve(START_CWD, env) : resolve(START_CWD, 'events');
}

interface ImportedEventFile {
  snapshot: LimitedChallengeSnapshot;
  hash: string;
}

function parseEventFile(raw: string): ImportedEventFile {
  const errors: string[] = [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    throw Object.assign(
      new Error(`JSON 解析失败: ${err instanceof Error ? err.message : String(err)}`),
      { cause: err },
    );
  }
  const obj = data as Record<string, unknown>;
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error('文件内容必须是 JSON 对象');
  }
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{1,63}$/.test(id) || id.startsWith('weekly-')) {
    errors.push('id 必须是 2-64 位字母/数字/下划线/连字符, 且不能以 weekly- 开头');
  }
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!title) errors.push('title 不能为空');
  const description =
    obj.description === undefined
      ? undefined
      : typeof obj.description === 'string'
        ? obj.description.trim()
        : '';
  if (description === '') errors.push('description 若提供必须是非空字符串');
  const startRaw = typeof obj.startAt === 'string' ? obj.startAt : '';
  const startAt = startRaw ? Date.parse(startRaw) : NaN;
  if (!Number.isFinite(startAt)) {
    errors.push('startAt 必须是带时区的 ISO8601 时间字符串');
  }
  const weeks = typeof obj.weeks === 'number' ? obj.weeks : Number(obj.weeks);
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52) {
    errors.push('weeks 必须是 1-52 的整数');
  }
  let endAt = NaN;
  if (Number.isFinite(startAt) && Number.isInteger(weeks) && weeks >= 1) {
    if (!isWeeklyBoundary(startAt)) {
      errors.push(
        `startAt 必须对齐 ${weeklyTimezone()} 的周日 23:55 (例如 2026-12-20T23:55:00+08:00)`,
      );
    }
    endAt = startAt + weeks * WEEK_MS;
    if (!isWeeklyBoundary(endAt)) errors.push('结束时间未对齐周日 23:55 边界');
  }

  const mapRaw = obj.map;
  const map: string[] = [];
  if (!Array.isArray(mapRaw) || mapRaw.length !== 7) {
    errors.push('map 必须是 7 行字符串数组');
  } else {
    mapRaw.forEach((row, y) => {
      if (typeof row !== 'string' || row.length !== 7) {
        errors.push(`map 第 ${y + 1} 行必须是 7 个字符`);
        return;
      }
      if (!/^[.~sa]+$/.test(row)) {
        errors.push(`map 第 ${y + 1} 行只能包含 . ~ s a`);
      }
      map.push(row);
    });
    if (map.length === 7 && map[3]?.[3] === '~') {
      errors.push('map 中心 (3,3) 不能是水池, 无人机必须生成在非水地面');
    }
    if (map.length === 7) {
      const waterCount = map.join('').split('~').length - 1;
      if (waterCount < 4) errors.push('map 至少需要 4 格水池 (~)');
    }
  }

  const weatherRaw = obj.weather;
  const weather: WeatherType[] = [];
  if (!Array.isArray(weatherRaw) || weatherRaw.length === 0) {
    errors.push('weather 必须是非空分段数组 [{ weather, turns }]');
  } else {
    let badSegment = false;
    for (let i = 0; i < weatherRaw.length; i++) {
      const seg = weatherRaw[i] as Record<string, unknown>;
      const weatherType = seg?.weather;
      const turns = seg?.turns;
      if (!isWeatherType(weatherType)) {
        errors.push(`weather[${i}].weather 必须是 clear/rain/heat/dust`);
        badSegment = true;
        continue;
      }
      if (!Number.isInteger(turns) || (turns as number) <= 0) {
        errors.push(`weather[${i}].turns 必须是正整数`);
        badSegment = true;
        continue;
      }
      for (let t = 0; t < (turns as number); t++) weather.push(weatherType);
    }
    if (!badSegment && weather.length !== DEFAULT_MAX_TURNS) {
      errors.push(`weather 总回合数必须为 ${DEFAULT_MAX_TURNS} (当前 ${weather.length})`);
    }
    if (weather.length > 0) {
      for (let i = 1; i < weather.length; i++) {
        const prev = weather[i - 1];
        const cur = weather[i];
        if (prev !== 'clear' && cur !== 'clear' && prev !== cur) {
          errors.push(`weather 必须在不同恶劣天气之间经过 clear (第 ${i} -> ${i + 1} 回合)`);
          break;
        }
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(errors.join('; '));
  }
  const hash = createHash('sha256').update(raw).digest('hex');
  return {
    snapshot: {
      id,
      kind: 'special',
      title,
      ...(description ? { description } : {}),
      startAt,
      endAt,
      maxTurns: DEFAULT_MAX_TURNS,
      map,
      weather,
      source: 'imported',
    },
    hash,
  };
}

const loggedErrors = new Map<string, string>();
const missingDirLogged = new Set<string>();

function upsertImportedEvent(fileName: string, parsed: ImportedEventFile): void {
  const { snapshot, hash } = parsed;
  const existing = getLimitedChallengeById(snapshot.id);
  if (existing) {
    if (existing.status !== 'scheduled' && existing.status !== 'cancelled') {
      if (existing.config_hash !== hash) {
        warn(
          `${fileName}: 活动 ${snapshot.id} 状态为 ${existing.status}, 已开始或已结束的活动不可修改, 忽略文件更新`,
        );
      }
      return;
    }
    if (existing.config_hash === hash && existing.status === 'scheduled') return;
  }
  const overlap = findSpecialOverlap(snapshot.startAt, snapshot.endAt, snapshot.id);
  if (overlap) {
    warn(
      `${fileName}: 活动 ${snapshot.id} 与已排期活动 ${overlap.id} 时间重叠 (${formatLocalDateTime(overlap.start_at)} ~ ${formatLocalDateTime(overlap.end_at)}), 已拒绝`,
    );
    return;
  }
  const cancelled = cancelCoveredWeeklyBySpecial(snapshot.startAt, snapshot.endAt);
  upsertLimitedChallenge({
    id: snapshot.id,
    kind: 'special',
    title: snapshot.title,
    description: snapshot.description ?? null,
    start_at: snapshot.startAt,
    end_at: snapshot.endAt,
    max_turns: snapshot.maxTurns,
    preset: null,
    map: JSON.stringify(snapshot.map),
    weather: JSON.stringify(snapshot.weather),
    source: 'imported',
    source_file: fileName,
    config_hash: hash,
    status: 'scheduled',
  });
  log(
    `已导入 ${fileName}: id=${snapshot.id} title=${snapshot.title} 周期=${formatLocalDateTime(snapshot.startAt)} ~ ${formatLocalDateTime(snapshot.endAt)}${cancelled.length ? ` 取消周挑战=${cancelled.join(',')}` : ''}`,
  );
}

/** 扫描 events 目录并同步特殊活动; 返回是否有活动变化 */
export function scanLimitedEvents(now = Date.now()): boolean {
  const dir = limitedEventsDir();
  if (!existsSync(dir)) {
    if (!missingDirLogged.has(dir)) {
      missingDirLogged.add(dir);
      log(`目录不存在 (跳过): ${dir}; 创建后会自动扫描特殊活动`);
    }
    return false;
  }
  missingDirLogged.delete(dir);
  let files: string[];
  try {
    files = readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith('.json'))
      .sort();
  } catch (err) {
    warn(`读取目录失败 ${dir}: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
  const seen = new Set<string>();
  let changed = false;
  for (const fileName of files) {
    seen.add(fileName);
    let raw: string;
    try {
      raw = readFileSync(join(dir, fileName), 'utf8');
    } catch (err) {
      warn(`读取 ${fileName} 失败: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    const hash = createHash('sha256').update(raw).digest('hex');
    const logKey = `${fileName}:${hash}`;
    let parsed: ImportedEventFile;
    try {
      parsed = parseEventFile(raw);
      if (loggedErrors.has(logKey)) loggedErrors.delete(logKey);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!loggedErrors.has(logKey)) {
        loggedErrors.set(logKey, message);
        warn(`${fileName}: 校验失败, 已忽略: ${message}`);
      }
      continue;
    }
    if (parsed.snapshot.startAt <= now) {
      const existing = getLimitedChallengeById(parsed.snapshot.id);
      if (!existing || existing.status === 'scheduled' || existing.status === 'cancelled') {
        const message = `startAt 必须晚于当前时间 (${formatLocalDateTime(now)}), 不能替换已开始/已过去的周期`;
        if (!loggedErrors.has(logKey)) {
          loggedErrors.set(logKey, message);
          warn(`${fileName}: ${message}`);
        }
      }
      continue;
    }
    const before = getLimitedChallengeById(parsed.snapshot.id)?.config_hash ?? null;
    upsertImportedEvent(fileName, parsed);
    if (before !== parsed.hash) changed = true;
  }
  // 文件被移除: 仅取消尚未开始的特殊活动; 已开始/已结束保持不变
  for (const row of listLimitedChallenges(['scheduled'])) {
    if (row.kind !== 'special' || row.source !== 'imported') continue;
    if (row.source_file && !seen.has(row.source_file)) {
      cancelLimitedChallenge(row.id);
      log(`文件已移除, 取消未开始的活动 id=${row.id}`);
      changed = true;
    }
  }
  return changed;
}

let watcherStarted = false;

export function startLimitedEventWatcher(): () => void {
  if (watcherStarted) return () => undefined;
  watcherStarted = true;
  log(`监听目录: ${limitedEventsDir()}`);
  scanLimitedEvents();
  const timer = setInterval(() => {
    scanLimitedEvents();
  }, SCAN_INTERVAL_MS);
  timer.unref?.();
  return () => {
    watcherStarted = false;
    clearInterval(timer);
  };
}
