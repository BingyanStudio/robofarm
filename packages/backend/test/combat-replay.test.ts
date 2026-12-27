import { describe, expect, it } from 'bun:test';
import type { ReplayFile } from '@robofarm/shared';
import { parseMatchReplayPayload } from '../src/services/combat';

const newReplay: ReplayFile = {
  mode: 'combat',
  maxTurns: 300,
  players: ['alice', 'bob'],
  version: '3.1.1',
  seed: 123,
  result: { type: 'finished', money: [100, 80] },
  rounds: [],
};

describe('parseMatchReplayPayload', () => {
  it('原样返回当前 ReplayFile 格式 (含 rounds)', () => {
    expect(parseMatchReplayPayload(JSON.stringify(newReplay))).toEqual(newReplay);
  });

  it('兼容旧版 { config, events } 格式', () => {
    const legacy = {
      config: { mode: 'combat', players: [{ name: 'alice' }, { name: 'bob' }], maxTurns: 300 },
      events: [{ type: 'turn', turn: 1 }],
    };
    expect(parseMatchReplayPayload(JSON.stringify(legacy))).toEqual(legacy);
  });

  it('拒绝损坏或无法识别的数据', () => {
    expect(parseMatchReplayPayload('{}')).toBeNull();
    expect(parseMatchReplayPayload('not-json')).toBeNull();
    expect(parseMatchReplayPayload('null')).toBeNull();
  });
});
