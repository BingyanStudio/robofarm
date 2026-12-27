// 缺水时机: 种下时按实际生长周期与缺水次数确定性结算, 不再使用随机数。
//
// 成熟回合不能处于缺水状态, 因此可缺水的生长回合为第 1..cycles-1 回合
// (回合从种下当回合开始计, 每回合生长进度推进 1)。若缺水次数不少于可缺水
// 回合数, 则每个生长回合都缺水; 否则把可缺水回合等分, 第 k 次缺水发生在
// round(k * (cycles-1) / count) 回合。

/**
 * 计算缺水触发点: 返回剩余生长回合数 (降序), 与 engine 的 growthRemaining
 * 对齐, 生长到该剩余回合数时进入 Thirsty。
 */
export function thirstSchedule(cycles: number, count: number): number[] {
  if (count <= 0 || cycles <= 1) return [];
  const growthTurns = cycles - 1;
  const turns: number[] = [];
  if (count >= growthTurns) {
    for (let turn = 1; turn <= growthTurns; turn++) turns.push(turn);
  } else {
    for (let k = 1; k <= count; k++) {
      turns.push(Math.round((k * growthTurns) / count));
    }
  }
  // turn 越大, 剩余生长回合越少; 触发点降序即对应 turn 升序
  return turns.map((turn) => cycles - turn);
}
