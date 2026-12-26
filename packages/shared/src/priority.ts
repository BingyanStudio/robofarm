// 移动冲突优先级: 玩家提交代码的总字节数 (UTF-8) 更少者优先。
// 这是纯函数, 前端本地模拟与后端服务端验证/竞技使用完全相同的计算方式。
export function codeByteLength(code: string): number {
  let bytes = 0;
  for (let i = 0; i < code.length; i++) {
    const c = code.charCodeAt(i);
    if (c < 0x80) {
      bytes += 1;
    } else if (c < 0x800) {
      bytes += 2;
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < code.length) {
      const next = code.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}
