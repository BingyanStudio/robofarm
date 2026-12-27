// 限时挑战时间工具: 固定时区的周日 23:00 生成 / 23:55 切换边界。
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const GENERATE_BEFORE_MS = 55 * 60 * 1000;

export function weeklyTimezone(): string {
  return process.env.WEEKLY_TIMEZONE?.trim() || 'Asia/Shanghai';
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function partsOf(ts: number, tz: string): ZonedParts {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const map: Record<string, number> = {};
  for (const part of fmt.formatToParts(new Date(ts))) {
    if (part.type !== 'literal') map[part.type] = Number(part.value);
  }
  return {
    year: map.year ?? 1970,
    month: map.month ?? 1,
    day: map.day ?? 1,
    hour: map.hour ?? 0,
    minute: map.minute ?? 0,
    second: map.second ?? 0,
  };
}

/** 将指定时区的本地日期时间换算为 UTC 毫秒 */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  tz = weeklyTimezone(),
): number {
  const target = Date.UTC(year, month - 1, day, hour, minute, 0);
  let ts = target;
  for (let i = 0; i < 3; i++) {
    const p = partsOf(ts, tz);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const offset = asUtc - ts;
    const next = target - offset;
    if (next === ts) break;
    ts = next;
  }
  return ts;
}

export interface WeeklySlot {
  startAt: number;
  endAt: number;
}

/** 当前时间所在的周挑战周期 (最近一个已过去的周日 23:55 起, 持续 7 天) */
export function weeklySlotFor(now: number, tz = weeklyTimezone()): WeeklySlot {
  const p = partsOf(now, tz);
  const localDateUtc = Date.UTC(p.year, p.month - 1, p.day);
  const weekday = new Date(localDateUtc).getUTCDay(); // 0 = Sunday
  let sundayUtc = localDateUtc - weekday * 24 * 60 * 60 * 1000;
  const dateOf = (utc: number) => {
    const d = new Date(utc);
    return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()] as const;
  };
  let [sy, sm, sd] = dateOf(sundayUtc);
  let startAt = zonedTimeToUtc(sy, sm, sd, 23, 55, tz);
  if (now < startAt) {
    sundayUtc -= WEEK_MS;
    [sy, sm, sd] = dateOf(sundayUtc);
    startAt = zonedTimeToUtc(sy, sm, sd, 23, 55, tz);
  }
  return { startAt, endAt: startAt + WEEK_MS };
}

/** 严格晚于 now 的下一个周日 23:55 边界 */
export function nextWeeklyBoundary(now: number, tz = weeklyTimezone()): number {
  return weeklySlotFor(now, tz).endAt;
}

/** 下一次 23:00 生成时间 (严格晚于 now) */
export function nextWeeklyGenerationTime(now: number, tz = weeklyTimezone()): number {
  const slot = weeklySlotFor(now, tz);
  const currentGen = slot.endAt - GENERATE_BEFORE_MS;
  if (now < currentGen) return currentGen;
  return slot.endAt + WEEK_MS - GENERATE_BEFORE_MS;
}

export function isWeeklyBoundary(ts: number, tz = weeklyTimezone()): boolean {
  if (!Number.isFinite(ts)) return false;
  const p = partsOf(ts, tz);
  const weekday = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  if (weekday !== 0 || p.hour !== 23 || p.minute !== 55 || p.second !== 0) return false;
  return zonedTimeToUtc(p.year, p.month, p.day, 23, 55, tz) === ts;
}

/** 周标识: 以生效周日 (Asia/Shanghai) 日期生成, 如 weekly-2026-12-27 */
export function weeklyChallengeId(startAt: number, tz = weeklyTimezone()): string {
  const p = partsOf(startAt, tz);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `weekly-${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function formatLocalDateTime(ts: number, tz = weeklyTimezone()): string {
  const p = partsOf(ts, tz);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`;
}

export function formatPeriodLabel(startAt: number, endAt: number, tz = weeklyTimezone()): string {
  const s = partsOf(startAt, tz);
  const e = partsOf(endAt, tz);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${s.year}-${pad(s.month)}-${pad(s.day)} ~ ${pad(e.month)}-${pad(e.day)}`;
}
