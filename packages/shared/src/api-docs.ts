// 后端 API 文档的单一数据来源: 结构化数据同时驱动
// - 纯 Markdown 输出 (GET /api-docs, 并入 GET /llms.txt)
// - 前端网页版文档页面 (#/api-docs, Tab 分类, 人类友好)
import { sectionMarkdown } from './docs';
import { SINGLE_CHALLENGE } from './single-challenge';

export interface ApiDocResponse {
  /** HTTP 状态码, 如 200 / 400 */
  code: string;
  /** 响应体 (JSON 示例或说明) */
  body: string;
  /** 可选补充说明 */
  note?: string;
}

export interface ApiDocEndpoint {
  /** HTTP 方法 (或 WS) */
  method: string;
  /** 路径 */
  path: string;
  /** 是否需要登录 */
  auth?: boolean;
  title: string;
  description: string;
  /** 请求头 */
  headers?: string[];
  /** 请求体 Schema (JSON 示例); 无请求体则省略 */
  request?: string;
  responses: ApiDocResponse[];
}

export interface ApiDocGroup {
  id: string;
  title: string;
  description?: string;
  endpoints: ApiDocEndpoint[];
}

/** 通用约定 (页面顶部展示; Base URL 由接入方动态补充) */
export const API_DOC_CONVENTIONS: string[] = [
  '请求与响应均为 application/json (除特殊说明外)',
  '认证: HTTP 使用 Cookie 会话 (robofarm_session); MCP 使用 login_finish 返回的 token 参数; GitHub 与 HUSTAPP 均未配置时为开发模式, 自动登录本地账号',
  '需要登录的接口在未登录时返回 401 {"error":"unauthorized"}',
  '非 2xx 响应体统一为 {"error": string}',
];

export const API_DOC_GROUPS: ApiDocGroup[] = [
  {
    id: 'auth',
    title: '认证 Auth',
    description: 'GitHub OAuth / HUSTAPP OIDC 登录与会话。',
    endpoints: [
      {
        method: 'GET',
        path: '/auth/me',
        auth: true,
        title: '当前登录用户',
        description: '返回当前登录的用户信息。开发模式始终返回本地账号。',
        headers: ['Cookie: robofarm_session=<token> (可选; 开发模式无需)'],
        responses: [
          {
            code: '200',
            body: '{ "user": { "id": 1, "name": "local-dev", "dev": true, "avatar": null } }',
          },
          { code: '401', body: '{ "error": "unauthorized" }' },
        ],
      },
      {
        method: 'GET',
        path: '/auth/providers',
        title: '登录方式状态',
        description:
          '返回各登录方式的配置与可用性: devMode、providers.github (configured/available/checking/lastCheckedAt/error)、providers.hustapp。GitHub 可用性来自后端最近的连通性探测, 不可达时 available=false, 前端与 MCP 据此提示/禁用 GitHub 登录。',
        responses: [
          {
            code: '200',
            body: '{ "devMode": false, "providers": { "github": { "configured": true, "available": true, "checking": false, "lastCheckedAt": 1720000000000, "error": null }, "hustapp": { "configured": true, "available": true, "checking": false, "lastCheckedAt": null, "error": null } } }',
          },
        ],
      },
      {
        method: 'GET',
        path: '/auth/github',
        title: 'GitHub 登录入口',
        description:
          '302 重定向到 GitHub 授权页 (生产); 开发模式直接重定向回前端菜单。未配置或 GitHub 暂时不可达时重定向回 /#/menu?login_error=github_unconfigured|github_unavailable。',
        headers: ['Cookie: robofarm_oauth_state=<签名 state> (下发, 回调时校验)'],
        responses: [{ code: '302', body: '重定向 (Location 头)' }],
      },
      {
        method: 'GET',
        path: '/auth/github/callback',
        title: 'GitHub OAuth 回调',
        description: 'OAuth 回调, 登录成功后写入会话 Cookie 并重定向回前端。',
        headers: ['Query: code, state'],
        responses: [
          { code: '302', body: '成功时写入会话 Cookie 并重定向到 /#/menu' },
          {
            code: '302',
            body: '失败 (state 无效/已过期/用户取消/GitHub 错误) 时重定向到 /#/menu?login_error=<原因>, 前端提示后再经 /auth/me 判定登录态',
          },
        ],
      },
      {
        method: 'GET',
        path: '/auth/hustapp',
        title: 'HUSTAPP 登录入口',
        description:
          '302 重定向到 HUSTAPP OIDC 授权页 (授权码 + PKCE, scope openid profile); 未配置时重定向回 /#/menu?login_error=hustapp_unconfigured。',
        headers: ['Cookie: robofarm_hustapp_tx=<签名 state/nonce/PKCE 事务> (下发, 回调时校验)'],
        responses: [{ code: '302', body: '重定向 (Location 头)' }],
      },
      {
        method: 'GET',
        path: '/auth/hustapp/callback',
        title: 'HUSTAPP OIDC 回调',
        description:
          '校验 state/nonce/PKCE, 换取令牌并通过 JWKS 校验 id_token; 成功后写入会话 Cookie 并重定向回前端。HUSTAPP 账号与 GitHub 账号相互独立。',
        headers: ['Query: code, state'],
        responses: [
          { code: '302', body: '成功时写入会话 Cookie 并重定向到 /#/menu' },
          {
            code: '302',
            body: '失败时重定向到 /#/menu?login_error=hustapp_access_denied|hustapp_state|hustapp_unavailable|hustapp_exchange|hustapp_error',
          },
        ],
      },
    ],
  },
  {
    id: 'profile',
    title: '个人信息 Profile',
    description: '个人信息页数据: 用户资料、单人挑战成绩与奖牌、多人战绩。',
    endpoints: [
      {
        method: 'GET',
        path: '/profile',
        auth: true,
        title: '个人信息',
        description:
          '返回当前登录用户的头像昵称、单人各挑战当前最佳成绩/排名/奖牌及历史赛期记录、多人胜负与胜率。current 无成绩时为 null; history 预留给每周挑战等已结束赛期。',
        responses: [
          {
            code: '200',
            body: '{ "user": { "id": 1, "name": "alice", "avatar": null, "dev": false }, "single": { "challenges": [ { "id": "classic", "title": "经典农场", "kind": "classic", "current": { "seasonId": "all-time", "bestScore": 1200, "rank": 2, "medal": "silver", "submissions": 4, "updatedAt": 1720000000000 }, "history": [] }, { "id": "weekly", "title": "限时挑战", "kind": "weekly", "current": null, "history": [] } ] }, "combat": { "wins": 5, "losses": 3, "total": 8, "winRate": 0.625 } }',
          },
          { code: '401', body: '{ "error": "unauthorized" }' },
        ],
      },
    ],
  },
  {
    id: 'limited',
    title: '限时挑战 Limited',
    description:
      '每周挑战与特殊活动共用的限时挑战接口 (地图/天气/验证/排行榜/提交历史与回放下载)。',
    endpoints: [
      {
        method: 'GET',
        path: '/limited/current',
        title: '当前限时挑战',
        description:
          '返回当前活动/结算中/即将开始的限时挑战快照: challenge (id/kind/title/description/startAt/endAt/map/weather) 与 status (active/closing/waiting)、nextStartAt、serverNow。地图 7x7, weather 为 500 回合数组。',
        responses: [
          {
            code: '200',
            body: '{ "challenge": { "id": "weekly-2026-12-27", "kind": "weekly", "title": "每周挑战", "startAt": 1798386900000, "endAt": 1798991700000, "maxTurns": 500, "map": ["......."], "weather": ["clear"] }, "status": "active", "nextStartAt": null, "serverNow": 1798400000000 }',
          },
        ],
      },
      {
        method: 'POST',
        path: '/limited/validate',
        auth: true,
        title: '提交限时挑战验证',
        description:
          '提交代码到当前开放的限时挑战; 23:55 关闭后返回 409。成功返回 seasonId, 用 GET /limited/validate?season=<id> 查询进度。',
        headers: ['Content-Type: application/json'],
        request: '{ "code": "function run(droneId) { ... }" }',
        responses: [
          { code: '200', body: '{ "ok": true, "seasonId": "weekly-2026-12-27" }' },
          { code: '409', body: '{ "error": "本周挑战已关闭, 正在结算" }' },
        ],
      },
      {
        method: 'GET',
        path: '/limited/validate',
        auth: true,
        title: '查询限时挑战验证状态',
        description:
          '查询当前用户指定 season 的验证进度与结果: busy/progress/score/error/runs/seasonId; 不传 season 时查询当前活动/结算中的挑战。',
        responses: [
          {
            code: '200',
            body: '{ "busy": false, "progress": 1, "score": 1200, "error": null, "runs": [1200], "seasonId": "weekly-2026-12-27" }',
          },
        ],
      },
      {
        method: 'GET',
        path: '/limited/leaderboard',
        title: '限时挑战排行榜',
        description:
          '返回当前或指定 ?season=<id> 周期的排行榜 (entries: name/score/rank/avatar/me) 与结束状态; avatar 为后端保存的头像 URL (HUSTAPP picture / GitHub 头像, 无头像为 null)。',
        responses: [
          {
            code: '200',
            body: '{ "seasonId": "weekly-2026-12-27", "title": "每周挑战", "ended": false, "entries": [ { "name": "alice", "score": 1200, "rank": 1, "avatar": "https://example.com/alice.png", "me": false } ] }',
          },
        ],
      },
      {
        method: 'GET',
        path: '/limited/history',
        auth: true,
        title: '限时挑战提交历史',
        description:
          '当前用户的限时挑战提交历史 (含每周挑战/特殊活动): id / seasonId / score / error / runs / has_replay / created_at; 可传 ?season=<id> 过滤赛期, 缺省返回最近全部限时挑战提交。记录 id 可用于 /limited/replay/:id。',
        responses: [
          {
            code: '200',
            body: '{ "entries": [ { "id": 12, "seasonId": "weekly-2026-12-27", "score": 1200, "error": null, "runs": [1200], "has_replay": true, "created_at": 1720000000000 } ] }',
          },
          { code: '401', body: '{ "error": "unauthorized" }' },
        ],
      },
      {
        method: 'GET',
        path: '/limited/replay/:id',
        auth: true,
        title: '下载限时挑战回放',
        description:
          '下载某条限时挑战提交的回放文件 (ReplayFile JSON, 仅本人且必须为 challenge_id=limited 的记录)。新提交保存 1 份回放 (run 缺省 0); 多局记录可携带 ?run=N 取第 N 局 (0 起)。',
        responses: [
          {
            code: '200',
            body: '回放文件 (JSON, ReplayFile 格式, 含 challenge/season 快照)',
            note: 'id: 限时挑战提交记录 id (见 GET /limited/history), run: 局序号 (从 0 起, 缺省 0)',
          },
          { code: '404', body: '{ "error": "记录不存在" }' },
        ],
      },
    ],
  },
  {
    id: 'single',
    title: '单人种植 Single',
    description: '代码提交、验证状态、历史、排行榜与回放下载。',
    endpoints: [
      {
        method: 'POST',
        path: '/single/validate',
        auth: true,
        title: '提交代码验证',
        description: `提交玩家代码, 启动服务器端验证: 按当前规则完整执行一局 (最多 ${SINGLE_CHALLENGE.maxTurns} 回合), 该局分数即最终成绩, 并保存 1 份回放。同一用户同时只能运行一个; 全局并发受限时返回 409 繁忙; 可通过 env SINGLE_SUBMIT_LIMIT_PER_MIN 开启每用户每分钟提交限流, 超限返回 429。`,
        headers: ['Content-Type: application/json'],
        request: '{ "code": "function run(droneId) { ... }" }',
        responses: [
          { code: '200', body: '{ "ok": true }' },
          { code: '400', body: '{ "error": "缺少代码" }' },
          { code: '409', body: '{ "error": "已有程序正在运行, 请等待完成" }' },
          { code: '429', body: '{ "error": "提交过于频繁, 请 N 秒后再试" }' },
        ],
      },
      {
        method: 'GET',
        path: '/single/validate',
        auth: true,
        title: '查询验证状态',
        description:
          '查询当前用户的验证进度与结果: score 为本次验证得分, runs 为各局单独得分 (新提交仅 1 局, 历史提交可能多局)。',
        responses: [
          {
            code: '200',
            body: '{ "busy": false, "progress": 1, "score": 25, "runs": [25], "error": null }',
          },
        ],
      },
      {
        method: 'GET',
        path: '/single/history',
        auth: true,
        title: '提交历史',
        description:
          '当前用户的提交历史: 总得分 score (多次验证平均值向上取整) 与各局得分 runs, has_replay 标记是否有回放可下载。',
        responses: [
          {
            code: '200',
            body: '{ "entries": [ { "id": 1, "score": 25, "error": null, "runs": [22, 28, 25, 26, 24], "has_replay": true, "created_at": 1720000000000 } ] }',
          },
        ],
      },
      {
        method: 'GET',
        path: '/single/leaderboard',
        title: '排行榜',
        description:
          '公开排行榜, 按大版本分 Tab (tabs): 历史冻结快照 + 当前版本实时榜前 50 名 (登录用户带 me 标记; entries 含 avatar 头像 URL, 无头像为 null)。携带 ?user=<用户名> 查询指定玩家的最高分与其在当前版本全榜的名次。',
        responses: [
          {
            code: '200',
            body: '{ "tabs": [ { "version": "v0.x", "current": false, "entries": [ { "name": "alice", "score": 1200, "rank": 1, "avatar": null, "me": false } ] }, { "version": "v3.x", "current": true, "entries": [ { "name": "bob", "score": 1500, "rank": 1, "avatar": "https://avatars.githubusercontent.com/u/1?v=4", "me": true } ] } ], "viewer": { "name": "bob", "score": 1500, "rank": 1, "avatar": "https://avatars.githubusercontent.com/u/1?v=4" } }',
          },
          {
            code: '200',
            body: '{ "user": { "name": "alice", "score": 1200, "rank": 3, "avatar": "https://example.com/alice.png" } }',
          },
        ],
      },
      {
        method: 'GET',
        path: '/single/replay/:id',
        auth: true,
        title: '下载回放',
        description:
          '下载某条提交的回放文件 (仅本人)。新提交保存 1 份回放 (run 缺省 0); 历史多局提交可携带 ?run=N 取第 N 局 (0 起)。回放格式见 llms.txt 附录或前端回放导入。',
        responses: [
          {
            code: '200',
            body: '回放文件 (JSON, ReplayFile 格式)',
            note: 'id: 提交记录 id, run: 局序号 (从 0 起, 缺省 0)',
          },
          { code: '404', body: '{ "error": "记录不存在" }' },
        ],
      },
    ],
  },
  {
    id: 'combat',
    title: '竞技模式 Combat',
    description: '出战代码、匹配、房间观战、历史与回放下载。',
    endpoints: [
      {
        method: 'GET',
        path: '/combat/state',
        auth: true,
        title: '出战状态',
        description: '当前用户的出战代码与战绩。未上传过时返回 null。',
        responses: [{ code: '200', body: '{ "code": "...", "wins": 2, "losses": 1 }' }],
      },
      {
        method: 'POST',
        path: '/combat/upload',
        auth: true,
        title: '上传出战代码',
        description: '上传出战代码 (上传后胜败清零)。',
        headers: ['Content-Type: application/json'],
        request: '{ "code": "..." }',
        responses: [
          { code: '200', body: '{ "ok": true }' },
          { code: '400', body: '{ "error": "缺少代码" }' },
        ],
      },
      {
        method: 'GET',
        path: '/combat/list',
        auth: true,
        title: '可挑战玩家',
        description: '可挑战的玩家列表 (排除自己)。',
        responses: [
          {
            code: '200',
            body: '{ "entries": [ { "id": 2, "name": "bob", "wins": 3, "losses": 2 } ] }',
          },
        ],
      },
      {
        method: 'POST',
        path: '/combat/start',
        auth: true,
        title: '发起对战',
        description: '向指定玩家发起对战 (每个玩家同时最多主动发起 1 场)。',
        headers: ['Content-Type: application/json'],
        request: '{ "id": 2 }',
        responses: [
          { code: '200', body: '{ "roomId": "a1b2c3d4e5f6" }' },
          {
            code: '400',
            body: '{ "error": "你已有一场进行中的对战, 请等待其结束后再发起新挑战" }',
          },
        ],
      },
      {
        method: 'GET',
        path: '/combat/room',
        title: '进行中的房间',
        description: '进行中的对战房间列表 (观战用, 无需登录)。',
        responses: [
          {
            code: '200',
            body: '{ "rooms": [ { "id": "a1b2c3", "players": ["alice", "bob"], "status": "running" } ] }',
          },
        ],
      },
      {
        method: 'GET',
        path: '/combat/history',
        auth: true,
        title: '历史对局',
        description: '当前用户的历史对局列表。',
        responses: [
          {
            code: '200',
            body: '{ "entries": [ { "id": 1, "opponent": "bob", "result": "win", "created_at": 1720000000000 } ] }',
          },
        ],
      },
      {
        method: 'GET',
        path: '/combat/replay/:id',
        auth: true,
        title: '下载对局回放',
        description: '某场对局的回放文件 (仅对局双方)。',
        responses: [
          { code: '200', body: '回放文件 (JSON, ReplayFile 格式)' },
          { code: '404', body: '{ "error": "记录不存在" }' },
        ],
      },
    ],
  },
  {
    id: 'ws',
    title: 'WebSocket',
    description: '对战房间实时推送通道。',
    endpoints: [
      {
        method: 'WS',
        path: '/ws/combat/room/:roomId',
        title: '房间实时推送',
        description:
          '对战房间实时推送 (观战 / 参战双方)。服务端推送消息: match-start / replay-buffer / turn / match-end / error。',
        headers: ['握手: GET 升级为 WebSocket'],
        responses: [
          {
            code: 'msg',
            body: '{ "type": "turn", "turn": 3, "events": [...] }',
            note: '类型: match-start | replay-buffer | turn | match-end | error',
          },
          { code: '1008', body: 'invalid path (房间不存在)' },
        ],
      },
    ],
  },
  {
    id: 'mcp',
    title: 'MCP',
    description: 'Model Context Protocol (streamable HTTP) 接入点。',
    endpoints: [
      {
        method: 'POST',
        path: '/mcp',
        title: 'MCP 接入',
        description:
          '向任意 AI Agent 提供游戏文档与后端 API 工具。工具: 文档 list_docs / get_doc / get_crop / get_map; 登录 login_status / login_start / login_finish; 通用代理 api_call; 单人 single_validate / single_validate_status / single_history / single_leaderboard / single_replay; 限时挑战 limited_current / limited_validate / limited_validate_status / limited_leaderboard / limited_history / limited_replay; 竞技 combat_state / combat_upload / combat_list / combat_start / combat_room / combat_history / combat_replay; Prompt write_player_code。login_start 的工具描述与返回结果会实时反映后端 GitHub 连通性探测状态。GET 返回 405 提示, DELETE 关闭会话。',
        headers: [
          'Content-Type: application/json',
          'MCP-Protocol-Version',
          'Mcp-Session-Id (后续请求携带)',
        ],
        request: 'MCP JSON-RPC 消息 (initialize / tools/call 等)',
        responses: [{ code: '200', body: 'MCP JSON-RPC 响应' }],
      },
      {
        method: 'TOOL',
        path: 'mcp: login_status',
        title: 'MCP 登录方式状态',
        description:
          '返回 devMode 与 providers.github / providers.hustapp (configured / available / checking / lastCheckedAt / error)。GitHub 是否可用以后端最近的连通性探测结果为准; Agent 应先调用此工具或读取 login_start 描述, 在 GitHub 不可用时改用 HUSTAPP。',
        responses: [
          {
            code: 'ok',
            body: '{ "devMode": false, "providers": { "github": { "configured": true, "available": false, "checking": false, "lastCheckedAt": 1720000000000, "error": "https://github.com 请求超时" }, "hustapp": { "configured": true, "available": true, "checking": false, "lastCheckedAt": null, "error": null } } }',
          },
        ],
      },
      {
        method: 'TOOL',
        path: 'mcp: login_start / login_finish',
        title: 'MCP 登录 (GitHub / HUSTAPP)',
        description:
          'login_start({ provider?: "github" | "hustapp" }) 返回对应授权地址与 state (缺省 github; 开发模式返回 dev: true)。login_start 的返回结果包含当前 providers 状态; 若 GitHub 连通性探测失败会返回错误并提示改用 provider=hustapp。浏览器完成授权后调用 login_finish(state) 领取 token (10 分钟内有效), 之后需要鉴权的工具调用以 token 参数传入 (不绑定会话)。',
        responses: [
          {
            code: 'ok',
            body: 'login_start: { provider, authorizeUrl, state, dev, providers } | login_finish: { ok: true, token }',
          },
          {
            code: 'error',
            body: '{ "provider": "github", "error": "GitHub 暂时不可用: ...", "providers": { ... }, "hint": "..." }',
          },
        ],
      },
      {
        method: 'TOOL',
        path: 'mcp: limited_*',
        title: 'MCP 限时挑战工具',
        description:
          '限时挑战/每周挑战专用工具: limited_current() 获取当前挑战; limited_validate(code, token) 提交代码; limited_validate_status(token, season?) 查询进度; limited_leaderboard(token?, season?) 查看排行榜; limited_history(token, season?) 列出提交历史 (含记录 id 与 has_replay); limited_replay(id, token, run?) 下载回放。也可用 api_call 访问对应 HTTP 路径。',
        responses: [
          {
            code: 'ok',
            body: '提交: { ok: true, seasonId } | 历史: { entries: [ { id, seasonId, score, runs, has_replay, ... } ] } | 回放: ReplayFile JSON',
          },
        ],
      },
      {
        method: 'TOOL',
        path: 'mcp: api_call',
        title: 'MCP 后端 API 代理',
        description:
          '通用代理: 任意 method + 相对路径 + JSON body 调用与 HTTP 共用调度的后端 API, 返回 { status, data }。访问需鉴权接口时以 token 参数携带登录凭证 (login_finish 返回); 不会自动携带会话 Cookie。',
        headers: [
          '参数: method (GET/POST/PUT/DELETE), path (相对路径), body (JSON, 可选), token (登录凭证, 可选)',
        ],
        request:
          '{ "method": "POST", "path": "/limited/validate", "body": { "code": "..." }, "token": "..." }',
        responses: [{ code: 'ok', body: '{ "status": 200, "data": { ... } }' }],
      },
    ],
  },
  {
    id: 'misc',
    title: '其他',
    description: '静态资源与文档路由。',
    endpoints: [
      {
        method: 'GET',
        path: '/',
        title: '前端应用',
        description: '前端单页应用 (发布版同端口托管)。',
        responses: [{ code: '200', body: 'index.html' }],
      },
      {
        method: 'GET',
        path: '/llms.txt',
        title: 'LLM 友好文档',
        description: '全部游戏文档按章节拼接 (text/plain), 供 AI 直接读取。',
        responses: [{ code: '200', body: 'text/plain' }],
      },
      {
        method: 'GET',
        path: '/config',
        title: '运行时配置',
        description:
          '前端启动时拉取的运行时配置: esbuild.wasm 单独部署时返回其 URL (字段 esbuildWasmUrl, 未配置为 null)。',
        responses: [
          {
            code: '200',
            body: '{ "esbuildWasmUrl": "https://cdn.example.com/esbuild.wasm" | null }',
          },
        ],
      },
      {
        method: 'GET',
        path: '/api-docs',
        title: 'API 文档 (Markdown)',
        description: '本 API 文档的纯 Markdown 版本。',
        responses: [{ code: '200', body: 'text/markdown' }],
      },
    ],
  },
];

/** 生成 API 文档 Markdown (专业后端文档格式); baseUrl 按实际部署动态传入 */
export function apiDocsMarkdown(baseUrl?: string): string {
  const out: string[] = [
    '# RoboFarm 后端 HTTP API 文档',
    '',
    '本文档描述 RoboFarm 后端当前暴露的全部 HTTP 接口与 WebSocket 通道。',
    '',
    '## 通用约定',
    '',
    `- Base URL: ${baseUrl ?? '与当前请求同源'}`,
    ...API_DOC_CONVENTIONS.map((c) => `- ${c}`),
    '',
    '---',
    '',
  ];
  for (const group of API_DOC_GROUPS) {
    out.push(`## ${group.title}`, '');
    if (group.description) out.push(group.description, '');
    for (const e of group.endpoints) {
      out.push(`### ${e.method} ${e.path}${e.auth ? ' 🔒' : ''}`, '');
      out.push(`**${e.title}**: ${e.description}`, '');
      out.push(`- **Method**: \`${e.method}\``);
      out.push(`- **Endpoint**: \`${e.path}\``);
      if (e.auth) out.push('- **Auth**: 需要登录 (Cookie 会话)');
      if (e.headers?.length) {
        out.push('- **Headers**:');
        for (const h of e.headers) out.push(`  - ${h}`);
      }
      if (e.request) {
        out.push('- **Request Schema**:', '', '```json', e.request, '```', '');
      }
      out.push('- **Responses**:');
      for (const r of e.responses) {
        out.push(`  - \`${r.code}\`: \`\`\`${r.body}\`\`\`${r.note ? ` — ${r.note}` : ''}`);
      }
      out.push('');
    }
    out.push('---', '');
  }
  out.push(
    '## 补充: 回放文件格式 (ReplayFile)',
    '',
    '```json',
    '{ "mode": "single | combat", "challengeId": "classic", "maxTurns": 500, "players": ["玩家"], "result": { "type": "finished", "money": [25] }, "rounds": [ { "round": 1, "drones": [{ "id": 0, "op": { "type": "plant", "crop": "strawberry" } }], "output": ["[log] ..."] } ] }',
    '```',
    '',
  );
  return out.join('\n');
}

/** LLM 友好文档: 游戏文档全部章节 + 后端 API 文档; baseUrl 按实际部署动态传入 */
export function llmTxt(baseUrl?: string): string {
  return `# RoboFarm 文档 (LLM 友好汇总)

本文件由游戏内全部文档章节与后端 API 文档拼接而成, 供 AI / 机器人直接读取。

- 网页版 API 文档: GET {BASE_URL}/api-docs (Markdown) 或前端 /#/api-docs
- MCP (streamable HTTP): POST {BASE_URL}/mcp; 登录前先调用 login_status 查看 GitHub / HUSTAPP 可用性, 再用 login_start(provider=github|hustapp) → 浏览器授权 → login_finish(state) 领取 token
- 限时挑战: GET /limited/current, POST/GET /limited/validate, GET /limited/leaderboard, GET /limited/history, GET /limited/replay/:id
- 玩家 API 文档章节: overview / operations / functions / types / crops / rules

---

${sectionMarkdown('all')}

---

${apiDocsMarkdown(baseUrl)}`;
}
