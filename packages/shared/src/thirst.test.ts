import { describe, it, expect } from 'bun:test';
import { thirstSchedule } from './thirst';

describe('thirstSchedule: 确定性缺水排布', () => {
  it('小麦 (30 周期, 2 次缺水): 第 15、29 生长回合', () => {
    // 触发点 = 剩余回合数: 30-15=15, 30-29=1
    expect(thirstSchedule(30, 2)).toEqual([15, 1]);
  });

  it('南瓜 (50 周期, 5 次缺水): 第 10、20、29、39、49 生长回合', () => {
    expect(thirstSchedule(50, 5)).toEqual([40, 30, 21, 11, 1]);
  });

  it('缺水回合严格递增且不重复', () => {
    for (let cycles = 2; cycles <= 120; cycles++) {
      for (let count = 1; count < cycles; count++) {
        const remaining = thirstSchedule(cycles, count);
        expect(remaining).toHaveLength(count);
        const turns = remaining.map((r) => cycles - r);
        expect(turns).toEqual([...turns].sort((a, b) => a - b));
        expect(new Set(turns).size).toBe(count);
        expect(turns[0]).toBeGreaterThanOrEqual(1);
        expect(turns[turns.length - 1]).toBeLessThanOrEqual(cycles - 1);
      }
    }
  });

  it('缺水次数不少于可缺水回合数时, 每个生长回合都缺水', () => {
    // 周期 10 → 9 个可缺水生长回合 (第 1..9 回合)
    expect(thirstSchedule(10, 9)).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(thirstSchedule(10, 20)).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1]);
  });

  it('无需浇水或周期不足 2 回合时不会缺水', () => {
    expect(thirstSchedule(30, 0)).toEqual([]);
    expect(thirstSchedule(1, 3)).toEqual([]);
    expect(thirstSchedule(0, 2)).toEqual([]);
  });
});
