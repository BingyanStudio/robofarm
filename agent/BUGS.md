# BUGS

此处记录所有已知 Bug。修复后在对应行打勾, 并简述修复方式。

- [x] 竞技模式: 行/列拦截 (InterceptRow / InterceptCol) 覆盖范围错误, 会误伤远处的偷菜无人机
    - 现象: 无人机在对方半场偷菜/种菜运营时, 偷菜金额会莫名清零。实际是对方施放行/列拦截后, 只要偷菜无人机与施法点**行距/列距 ≤ 1** 就会被拦截 —— 哪怕相距 10 格, 甚至已经回到自己半场也会被拦。
    - 原因: `engine.ts` 阶段 3 的行/列拦截只比较垂直轴距离 (axis `row` 比较 y, `col` 比较 x, 上限 1), 实际覆盖的是"3 整条行/列带", 且比较的是错误的轴; 与文档 (docs.ts / AGENTS.md: 以施法点为中心的行/列 **3 格**) 不符。
    - 修复: 改为与 `HarvestRow/Col` 等行/列操作完全一致的 3 格范围 —— 行: 同一行 (y 相同) 且 `|Δx| ≤ 1`; 列: 同一列 (x 相同) 且 `|Δy| ≤ 1`。同步更新 `engine.test.ts` 的 InterceptRow 用例, 并新增回归用例 (远处 / 其他行 / 其他列均不再误伤)。
- [x] 多人对战: 历史对局下载的回放文件内容为空 `{}`
    - 现象: 多人对战结束后在"历史记录"中点击"下载回放", 得到 `{}`; 回放页也无法播放。
    - 原因: 对局结束已改为按新 `ReplayFile` 格式 (`rounds` 等) 入库, 但 `matchReplay` 仍按旧格式只返回 `{ config, events }`; 新格式中这两个字段不存在, JSON 序列化时被丢弃, 响应因此变为 `{}`。
    - 修复: `matchReplay` 改为原样返回完整回放载荷, 新增 `parseMatchReplayPayload` 统一兼容新 `ReplayFile` 与旧 `{ config, events }` 格式; 新增 `combat-replay.test.ts` 回归用例。历史对局列表补充"观看"按钮, 可直接跳转回放页播放。
- [x] 单人模式: 本地"保存回放"的 rounds 为空, 回放无法重演
    - 原因: `GameRunner` 的 precompute 模式 (`runFullSimulation`) 没有调用 `onTurn`, 而单人回放录制依赖该回调收集每回合操作。
    - 修复: precompute 循环中补调 `onTurn`; 同时新增 `onSimulated(result, events)` 供教程在模拟完成后判定通关。新增教程可解性回归测试覆盖自定义世界与目标判定。
- [x] 农业入门关卡树: 拖拽功能上线后点击关卡无法进入
    - 原因: 画布在 `pointerdown` 时立即 `setPointerCapture`, 使随后的 click 目标变成画布而非关卡按钮, 按钮的 onClick 不再触发。
    - 修复: 只在拖动超过阈值后才捕获指针; 普通点击不再 capture, click 正常落到关卡按钮, 拖动结束则抑制误触 click。
