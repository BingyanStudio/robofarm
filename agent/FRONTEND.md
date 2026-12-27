# Frontend

本文档描述游戏前端的结构与功能


## 全局

1. 右上角显示登录状态（GitHub / HUSTAPP）
2. 未登录时点击头像弹出登录方式选择弹窗（GitHub / HUSTAPP）；弹窗打开期间轮询 `/auth/providers` 与窗口聚焦时刷新状态，GitHub 不可达或未配置时禁用对应按钮
3. 后端的 GitHub 可用性监控结果通过 `/auth/providers` 提供给前端，恢复后按钮自动重新启用
4. 已登录时点击头像进入个人信息页 (`#/profile`): 头像昵称、种植挑战最佳成绩与前三名奖牌、多人胜负/胜率; 单人挑战按 `challenges[]` 渲染并为未来赛期 `history[]` 预留展示


## 1. 开始界面

开始界面是玩家访问 url 看到的第一个界面，包含:
1. 游戏标题
2. 游戏简要介绍
3. 开始按钮: 按下后进入主菜单


## 2. 主菜单

主菜单提供 3 个按钮: 
1. 单人种植: 按下后进入单人种植界面
2. 模拟竞技: 按下后进入模拟竞技模式界面
2. 多人竞技: 按下后进入多人竞技匹配界面
3. 文档: 按下后进入完整文档界面 (`#/manual`)，右侧边栏为「索引」(Tab 切换无人机操作签名与作物)


## 3. 单人种植

单人种植界面有如下布局: 

1. 代码框: 左侧 35% 为代码框，拥有行号显示、行高亮、简单语法补全等功能; 其中的代码通过 localstorage 存储
2. 游戏界面: 右侧剩余部分为游戏画布，可以缩放、拖拽观察游戏场地情况
3. 日志界面: 底部，长 100%, 高 10%, 显示程序日志和报错
4. 开始、步进、重启按钮，回合计数器: 位于游戏界面下方，图标按钮，按下后分别执行对应功能
5. 提交按钮: 
    1. 未登录时: Tooltip 显示需要登录
    2. 有一个程序正在服务器运行: disable, 不允许点击


## 4. 模拟竞技

模拟竞技有如下布局:

1. 完全复用单人种植的布局 (代码层面复用)
2. 代码框分为 2 个 Tab, 可切换，左 Tab 用于给我方无人机编程，右 Tab 用于给对方无人机编程
3. 取消提交按钮


## 5. 多人竞技匹配页面

1. 代码框: 左侧 35% 为代码框，拥有行号显示、行高亮、简单语法补全等功能; 其中的代码通过 localstorage 存储，且与模拟竞技同步
2. 上传按钮: 位于代码框底部点击则上传代码框内的代码为出战代码
3. 瀑布流，显示数据库已有的全部上传代码，按照胜率从高到低排序，不显示代码内容，仅显示玩家名称和胜败数量，点击一个，即可进入战斗界面


## 6. 多人竞技页面

1. 完全复用单人种植的布局 (代码层面复用)
2. 代码框不可编辑, 内部显示当前出战的代码
3. 取消步进、重启、提交按钮
4. 开始按钮功能修改: 按下后则给服务器发送信号, 服务器开始推演
5. 与服务器建立 websocket, 接收服务器传回的战斗情况并渲染到游戏界面


## 7. 回放页面

1. 游戏界面: 显示游戏内容 (支持根据游戏模式切换单人和多人地图)
2. 开始、步进、步退、加速、减速、重启按钮: 对应回放功能


## 8. 观战界面

1. 列出当前全部的多人竞技房间
2. 可以选择房间进入
3. 进入后显示游戏界面，接受后端传过来的信息渲染
---

# 实现要点

以下为前端实现层面的非显而易见知识; 引擎规则见 [ENGINE.md](ENGINE.md),
玩家程序沙箱见 [EXECUTION.md](EXECUTION.md), 后端见 [BACKEND.md](BACKEND.md)。

## 路由与生命周期

- 无框架, hash 路由在 `main.ts` (按 route 动态 import screen, 保持瘦首屏);
  布局辅助在 `ui.ts` / `game-layout.ts`。
- `main.ts` 的 screen 可返回 cleanup 函数, 或 `{ update(params), dispose() }` 句柄:
  - 同一路由仅 query 变化时优先调用 `update` (不销毁/重建页面), 用于完整手册
    `#/manual?doc=...` 切换文档: 左侧导航 DOM/搜索框/滚动位置完全保留, 仅右侧内容刷新。
  - 离开路由时调用 cleanup/dispose 释放 Worker、定时器、WebSocket、编辑器与 Renderer。
- `Renderer.dispose()` 释放 resize/pointer 监听、ResizeObserver、rAF 与 tooltip;
  `GameRunner.dispose()` 停止定时器、释放 Worker 并销毁 renderer, 并用 generation
  代次防止异步编译/模拟在离开页面后回写状态。
- 旧 `#/api-docs` 路由重定向到 `#/manual?doc=api-conventions`; 菜单入口为「文档」
  (`#/manual`)。

## 编辑器与渲染

- 编辑器: CodeMirror 6, `ui/editor.ts`; 切换 tab 用 `EditorHandle.dom` 重新挂载
  (不要重建 EditorView); 动态只读用 StateField + readOnlyEffect (游戏进行中锁定);
  `EditorHandle.destroy()` 释放 CodeMirror。
- 渲染: `core/renderer.ts` 纯 Canvas, 快照驱动; 首次渲染自动 fit, 之后保留缩放/平移。
  Teleport 事件 (`move` 带 `teleport: true`) 使用淡出/光环/淡入特效,
  普通移动使用滑动补间。
- **贴图**: `public/sprites/` (规范见 agent/SPRITE.md)。`sprites.ts` 负责加载
  (模块级缓存, 缺图不阻塞), `renderer.ts` 优先贴图、失败回退程序化绘制:
  - 地块: grass.svg (无作物) / field.svg (有作物) / water.svg
  - 无人机: drone.svg / drone_enemy.svg (机身+螺旋桨, 机身区域为图片坐标
    (149,143)-(383,324), 中心 (266,233.5)); 编号画在额头 (机身上半部),
    眼睛 drone_eyes.svg 画在机身中心、移动时向移动方向偏移 (动画插值)。
    调整渲染位置: `drawDroneSprite` 里的 BODY_* 常量与眼睛 kE/偏移参数。
  - 作物: `crop/<type>_<n>.avif` 正方形铺满一格, 生长阶段由
    `cropStageIndex()` (进度 = 1 - 剩余/总生长) 均匀映射。

## 本地执行与回合循环

- 本地执行: `core/browser-program.ts` (看门狗超时, 超时 terminate Worker) +
  `core/player-worker.ts` (`new Function` 沙箱, 详见 [EXECUTION.md](EXECUTION.md))。
- **GameRunner** (`core/game-runner.ts`): 单人种植 / 模拟竞技共用的回合循环
  (编译→开始→步进/暂停/调速→结束, 含首次编译下载日志与编译锁)。
  屏幕只注入 buildGame (编译+构建控制器) / setEditorLocked / gameStartLog / onEnd,
  不要在两个 screen 里重复实现开始/暂停/步进逻辑。
- precompute 模式先把全部回合模拟完并收集事件/快照, 播放时按已模拟时间轴推进;
  回合上限来自 `previewWorld().maxTurns`。
- 回放页与 GameRunner 共用 `core/scrubber.ts` 的进度条组件; 回放初始世界按
  `ReplayFile.challengeId`/seed 重建 (旧格式回退默认地图)。
- `core/stats-core.ts` 是纯事件统计计算 (无 DOM), `core/stats.ts` 负责统计弹窗与绘图。

## 文档 / 手册 / 索引

- 内容单一来源: `shared/src/docs.ts` (操作/函数/类型/作物/规则与 `summary`/`sceneId`)、
  `shared/src/api-docs.ts` (后端 API)。
- 右侧 **索引** (`docs/quick-index.ts`): Tab 切换「无人机操作」(显示 `Xxx(args)` 签名与摘要)
  与「作物」, 点击条目跳转 `#/manual?doc=<id>`; 教程里的 API 链接调用 `openApiDoc(ref)`: 操作/作物打开索引
  并高亮定位, 其它条目 (函数/类型) 直接跳转完整手册。
- **完整手册** (`screens/manual.ts` + `docs/manual-catalog.ts`): `#/manual`
  左侧「游戏 / 服务」两个 Tab 切换章节列表, Tab 与搜索框固定在滚动区上方,
  分组标题可折叠/展开; 右侧渲染文档 (含作物与 4 种土地的图鉴页);
  「AI / Agent 接入」内容并入「游戏概览」页, 不再单独分组。
  `MAIN` 路由调用 screen 的 `update(params)` 实现同路由 query 切换仅刷新正文。
  旧 `#/api-docs` 重定向到 `#/manual?doc=api-conventions`。
- **示例场景**: `shared/src/doc-scenes.ts` 定义每个操作的小地图与脚本操作, 用真实
  `GameController` 确定性模拟; 前端 `docs/scene-player.ts` 用 Renderer/GameView
  循环播放 (离屏暂停、prefers-reduced-motion 默认暂停、可手动播放/暂停)。
- 文档正文由 `docs/doc-format.ts` 用 `marked` 渲染完整 GFM Markdown (列表/标题/表格/引用/代码块/行内强调/链接), 内部 `#ref` 链接改写为 `#/manual?doc=ref`。
- 场景允许悬停查看地块/作物/无人机信息 (禁用缩放/拖拽, tooltip 位于画布容器右上角);
  作物演示不展示右侧代码框 (DocScene 无 code 字段)。
- 操作场景右侧代码框 (`docs/scene-code.ts`): 只读 CodeMirror 6 + TypeScript 语言高亮,
  支持局部选中复制、横向滚动与关键行 line decoration 高亮; 代码来自
  `docSceneCodeFor(scene, docId)` (共用场景可按 docId 覆盖高亮/代码)。
- MCP 接入卡片在 `docs/mcp-guide.ts`, 展示在手册「接入与工具」页。

## 存储与构建

- localStorage 键: `robofarm.single`、`robofarm.simulate.me` (与多人匹配页同步)、
  `robofarm.simulate.enemy`、`robofarm.log-height`、`robofarm.editor-width`、
  `robofarm.tutorial.*`、`robofarm.version`。
- **head 注入**: `WEBSITE_EXTRA_HEADER` 环境变量 (来自 shell 或 `packages/frontend/.env`,
  vite.config.ts 用 loadEnv 读取) 在构建时经插件 `inject-extra-header` 注入 `</head>` 前,
  未设置则 HTML 不变。
- 改前端后至少运行 `bun run --filter @robofarm/frontend build` (含 tsc --noEmit 与 Vite 构建);
  根 `bun run typecheck` 会先构建 shared 声明再检查各包。
