import { describe, expect, it } from 'bun:test';
import { codeByteLength } from './priority';

describe('priority: 代码字节数', () => {
  it('按 UTF-8 字节数计算', () => {
    expect(codeByteLength('abc')).toBe(3);
    expect(codeByteLength('中文')).toBe(6);
    expect(codeByteLength('😀')).toBe(4);
    expect(codeByteLength('a中😀')).toBe(1 + 3 + 4);
  });
});
