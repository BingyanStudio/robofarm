// RoboFarm 游戏 API 文档的 MCP 服务器。
// 向任意接入的 Agent (Claude Desktop / Cursor / mcp-remote 等) 提供
// AI 友好的游戏 API 文档 (Markdown), 内容来自 shared/src/docs.ts
// (与前端右侧手册同一事实来源)。
//
// 使用底层 Server API + 原生 JSON Schema (不依赖 zod 版本兼容性)。
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import {
  CROPS,
  DOC_SECTIONS,
  DOC_OPERATIONS,
  isCropType,
  sectionMarkdown,
  cropDocEntries,
  createSingleWorld,
  createCombatWorld,
  GAME_VERSION,
  BaseCrop,
  plantableTiles,
  SINGLE_CHALLENGE,
} from '@robofarm/shared';
import {
  mcpLoginStart,
  mcpLoginFinish,
  userFromToken,
  getAuthProviders,
  type AuthUser,
  type LoginProvider,
} from '../auth';
import * as api from '../services/api';

const DOC_TITLES: Record<string, string> = {
  overview: '游戏概览',
  operations: '无人机操作',
  functions: 'API 函数',
  types: '数据类型',
  crops: '作物一览',
  rules: '规则',
  all: '全部文档',
};

const ALL_SECTIONS = [...DOC_SECTIONS] as string[];

export interface McpServerOptions {
  /** 后端对外地址 (登录授权回调兜底 / 文档链接), 由会话创建时的请求推导 */
  baseUrl?: string;
}

export function createMcpServer(opts: McpServerOptions = {}): Server {
  const server = new Server(
    { name: 'robofarm-docs', version: GAME_VERSION },
    { capabilities: { resources: {}, tools: {}, prompts: {} } },
  );
  // 无状态设计: 不保存任何会话内登录状态。需要鉴权的工具每次调用都通过
  // token 参数携带登录凭证 (login_finish 返回), 现场解析用户。

  const authStatus = () => {
    const data = getAuthProviders();
    const gh = data.providers.github;
    const hustapp = data.providers.hustapp;
    const githubText = data.devMode
      ? '开发模式（无需登录）'
      : !gh.configured
        ? '未配置'
        : gh.available
          ? '可用'
          : gh.checking || gh.lastCheckedAt === null
            ? '连通性检测中（暂不可用）'
            : `不可用（${gh.error ?? '探测失败'}）`;
    const hustappText = data.devMode
      ? '开发模式（无需登录）'
      : !hustapp.configured
        ? '未配置'
        : hustapp.available
          ? '可用'
          : '不可用';
    return {
      data,
      text: `GitHub=${githubText}，HUSTAPP=${hustappText}`,
      githubUsable: !data.devMode && gh.configured && gh.available,
    };
  };

  // ---- 资源列表 / 读取 ----
  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: ALL_SECTIONS.map((s) => ({
      uri: `robofarm://docs/${s}`,
      name: `${DOC_TITLES[s]}文档`,
      mimeType: 'text/markdown',
      description: `RoboFarm 游戏 API 文档章节: ${DOC_TITLES[s]}`,
    })),
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
    const m = /^robofarm:\/\/docs\/(\w+)$/.exec(req.params.uri);
    const section = m ? m[1] : '';
    if (!ALL_SECTIONS.includes(section)) {
      throw new Error(
        `未知文档资源: ${req.params.uri}。可用: robofarm://docs/{${ALL_SECTIONS.join('|')}}`,
      );
    }
    return {
      contents: [
        { uri: req.params.uri, mimeType: 'text/markdown', text: sectionMarkdown(section) },
      ],
    };
  });

  // ---- 工具 ----
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const status = authStatus();
    return {
      tools: [
        {
          name: 'list_docs',
          description: '列出 RoboFarm 游戏 API 文档的全部章节',
          inputSchema: { type: 'object', properties: {} },
        },
        {
          name: 'get_doc',
          description:
            '获取 RoboFarm 游戏 API 文档的指定章节 (Markdown, AI 友好格式): 操作类、API 函数、数据类型、作物、规则',
          inputSchema: {
            type: 'object',
            properties: {
              section: {
                type: 'string',
                enum: ALL_SECTIONS,
                description: '章节 id',
              },
            },
            required: ['section'],
          },
        },
        {
          name: 'get_crop',
          description:
            '获取指定作物的完整参数 (成本/收获/成熟回合/需水/可种地块) 与描述, 返回 JSON',
          inputSchema: {
            type: 'object',
            properties: {
              crop: { type: 'string', description: '作物代码名, 如 strawberry' },
            },
            required: ['crop'],
          },
        },
        {
          name: 'get_map',
          description:
            '获取指定游戏模式的地图: 尺寸、地块布局 (soil/water)、无人机出生点, 返回 JSON',
          inputSchema: {
            type: 'object',
            properties: {
              mode: {
                type: 'string',
                enum: ['single', 'combat'],
                description: '游戏模式: single 单人 / combat 竞技',
              },
            },
            required: ['mode'],
          },
        },
        {
          name: 'login_status',
          description:
            '查询当前登录方式状态: 返回 devMode 与 providers.github / providers.hustapp (configured / available / checking / lastCheckedAt / error)。GitHub 是否可用以后端最近的连通性探测结果为准; 不可用时请改用 HUSTAPP 登录。',
          inputSchema: { type: 'object', properties: {} },
        },
        {
          name: 'login_start',
          description: `登录第一步: provider 可选 github (默认) 或 hustapp, 返回对应授权地址与 state。当前后端状态: ${status.text}。开发模式下无需登录 (dev: true); 若 GitHub 当前不可用, 请改用 provider=hustapp (若 HUSTAPP 可用)。浏览器完成授权后, 用返回的 state 调用 login_finish 领取登录凭证 token。`,
          inputSchema: {
            type: 'object',
            properties: {
              provider: {
                type: 'string',
                enum: ['github', 'hustapp'],
                description:
                  '登录方式: github (默认) 或 hustapp; 以 login_status 返回的当前可用性为准',
              },
            },
          },
        },
        {
          name: 'login_finish',
          description:
            '登录第二步 (GitHub / HUSTAPP 通用): 用 login_start 返回的 state 领取登录凭证 token (浏览器授权完成后, 10 分钟内有效)。返回的 token 需保存, 之后调用需要鉴权的工具时作为 token 参数传入 (无状态凭证, 不绑定会话)。',
          inputSchema: {
            type: 'object',
            properties: { state: { type: 'string', description: 'login_start 返回的 state' } },
            required: ['state'],
          },
        },
        {
          name: 'api_call',
          description:
            '调用后端 API: 任意 method + 相对路径 + JSON body, 返回 { status, data }。进程内直调; 访问需鉴权接口时以 token 参数携带登录凭证 (login_finish 返回)。',
          inputSchema: {
            type: 'object',
            properties: {
              method: {
                type: 'string',
                enum: ['GET', 'POST', 'PUT', 'DELETE'],
                description: 'HTTP 方法 (默认 GET)',
              },
              path: {
                type: 'string',
                description: '相对路径, 如 /single/validate 或 /single/replay/1',
              },
              body: { type: 'object', description: 'JSON 请求体 (POST/PUT 时)' },
              token: {
                type: 'string',
                description: '登录凭证 (login_finish 返回; 访问需鉴权接口时必填)',
              },
            },
            required: ['path'],
          },
        },
        // ---- 单人种植 (需登录, 除排行榜) ----
        {
          name: 'single_validate',
          description: `提交玩家代码并启动服务器端单人验证 (最多 ${SINGLE_CHALLENGE.maxTurns} 回合), 同一用户同时只能运行一个。之后用 single_validate_status 查询进度与分数。`,
          inputSchema: {
            type: 'object',
            properties: {
              code: { type: 'string', description: '玩家 TypeScript 代码 (含入口函数 run)' },
              token: { type: 'string', description: '登录凭证 (login_finish 返回)' },
            },
            required: ['code', 'token'],
          },
        },
        {
          name: 'single_validate_status',
          description: '查询当前用户的单人验证状态: busy / progress (0-1) / score / error。',
          inputSchema: {
            type: 'object',
            properties: { token: { type: 'string', description: '登录凭证 (login_finish 返回)' } },
            required: ['token'],
          },
        },
        {
          name: 'single_history',
          description:
            '当前用户的经典农场 (classic) 提交历史 (id / score / error / runs 各局得分 / has_replay / created_at)。限时挑战/每周挑战历史请用 limited_history。',
          inputSchema: {
            type: 'object',
            properties: { token: { type: 'string', description: '登录凭证 (login_finish 返回)' } },
            required: ['token'],
          },
        },
        {
          name: 'single_leaderboard',
          description:
            '单人种植公开排行榜 (name / score / me)。无需登录; 传 token 时自己的条目标记 me。',
          inputSchema: {
            type: 'object',
            properties: {
              token: { type: 'string', description: '登录凭证 (可选, 用于标记自己的条目)' },
            },
          },
        },
        {
          name: 'single_replay',
          description:
            '下载某条经典农场提交的回放文件 (ReplayFile JSON, 仅本人可见)。新提交仅包含 1 局回放 (run 缺省 0); 历史多局提交可用 run 参数选择局序号 (0 起)。限时挑战回放请用 limited_replay。',
          inputSchema: {
            type: 'object',
            properties: {
              id: { type: 'number', description: '提交记录 id (见 single_history)' },
              run: { type: 'number', description: '局序号 0-4 (缺省 0)' },
              token: { type: 'string', description: '登录凭证 (login_finish 返回)' },
            },
            required: ['id', 'token'],
          },
        },
        // ---- 限时挑战 / 每周挑战 (当前挑战与排行榜公开, 其余需登录) ----
        {
          name: 'limited_current',
          description:
            '获取当前限时挑战 (每周挑战 / 特殊活动): challenge 快照 (id / kind / title / startAt / endAt / map / weather) 与 status (active/closing/waiting)、nextStartAt、serverNow。',
          inputSchema: { type: 'object', properties: {} },
        },
        {
          name: 'limited_validate',
          description:
            '提交玩家代码到当前开放的限时挑战并启动服务器端验证; 成功后返回 seasonId, 再用 limited_validate_status(season) 查询进度与分数。同一用户同时只能运行一个验证, 23:55 关闭后返回 409。',
          inputSchema: {
            type: 'object',
            properties: {
              code: { type: 'string', description: '玩家 TypeScript 代码 (含入口函数 run)' },
              token: { type: 'string', description: '登录凭证 (login_finish 返回)' },
            },
            required: ['code', 'token'],
          },
        },
        {
          name: 'limited_validate_status',
          description:
            '查询当前用户限时挑战验证状态: busy / progress (0-1) / score / error / runs / seasonId。不传 season 时查询当前活动/结算中的挑战。',
          inputSchema: {
            type: 'object',
            properties: {
              season: {
                type: 'string',
                description: '挑战 season id (如 weekly-2026-12-27), 可选',
              },
              token: { type: 'string', description: '登录凭证 (login_finish 返回)' },
            },
            required: ['token'],
          },
        },
        {
          name: 'limited_leaderboard',
          description:
            '限时挑战公开排行榜 (entries: name / score / rank / me) 与 ended 状态; 传 season 查询指定赛期, 缺省为当前赛期。无需登录; 传 token 时自己的条目标记 me。',
          inputSchema: {
            type: 'object',
            properties: {
              season: { type: 'string', description: '挑战 season id, 可选 (缺省当前赛期)' },
              token: { type: 'string', description: '登录凭证 (可选, 用于标记自己的条目)' },
            },
          },
        },
        {
          name: 'limited_history',
          description:
            '当前用户的限时挑战提交历史 (id / seasonId / score / error / runs / has_replay / created_at); 可按 season 过滤, 缺省返回最近全部限时挑战提交。记录 id 可用于 limited_replay。',
          inputSchema: {
            type: 'object',
            properties: {
              season: { type: 'string', description: '挑战 season id, 可选' },
              token: { type: 'string', description: '登录凭证 (login_finish 返回)' },
            },
            required: ['token'],
          },
        },
        {
          name: 'limited_replay',
          description:
            '下载某条限时挑战提交的回放文件 (ReplayFile JSON, 仅本人可见)。run 缺省 0; 历史多局提交可用 run 选择局序号 (0 起)。',
          inputSchema: {
            type: 'object',
            properties: {
              id: { type: 'number', description: '限时挑战提交记录 id (见 limited_history)' },
              run: { type: 'number', description: '局序号 (缺省 0)' },
              token: { type: 'string', description: '登录凭证 (login_finish 返回)' },
            },
            required: ['id', 'token'],
          },
        },
        // ---- 竞技模式 (需登录, 除观战房间) ----
        {
          name: 'combat_state',
          description: '当前用户的出战代码与战绩 (code / wins / losses), 未上传过返回 null。',
          inputSchema: {
            type: 'object',
            properties: { token: { type: 'string', description: '登录凭证 (login_finish 返回)' } },
            required: ['token'],
          },
        },
        {
          name: 'combat_upload',
          description: '上传竞技出战代码 (上传后胜败清零)。',
          inputSchema: {
            type: 'object',
            properties: {
              code: { type: 'string', description: '出战 TypeScript 代码' },
              token: { type: 'string', description: '登录凭证 (login_finish 返回)' },
            },
            required: ['code', 'token'],
          },
        },
        {
          name: 'combat_list',
          description: '可挑战的玩家列表 (id / name / wins / losses, 排除自己)。',
          inputSchema: {
            type: 'object',
            properties: { token: { type: 'string', description: '登录凭证 (login_finish 返回)' } },
            required: ['token'],
          },
        },
        {
          name: 'combat_start',
          description: '向指定玩家发起竞技对战, 返回 roomId。每个玩家同时最多主动发起 1 场。',
          inputSchema: {
            type: 'object',
            properties: {
              opponentId: { type: 'number', description: '对手用户 id (见 combat_list)' },
              token: { type: 'string', description: '登录凭证 (login_finish 返回)' },
            },
            required: ['opponentId', 'token'],
          },
        },
        {
          name: 'combat_room',
          description: '进行中的对战房间列表 (观战用, 无需登录): id / players / status。',
          inputSchema: { type: 'object', properties: {} },
        },
        {
          name: 'combat_history',
          description:
            '当前用户的历史对局列表 (id / opponent / opponentId / result / created_at)。',
          inputSchema: {
            type: 'object',
            properties: { token: { type: 'string', description: '登录凭证 (login_finish 返回)' } },
            required: ['token'],
          },
        },
        {
          name: 'combat_replay',
          description: '下载某场对战回放 (ReplayFile JSON, 兼容旧版格式; 仅对局双方可见)。',
          inputSchema: {
            type: 'object',
            properties: {
              id: { type: 'number', description: '对局 id (见 combat_history)' },
              token: { type: 'string', description: '登录凭证 (login_finish 返回)' },
            },
            required: ['id', 'token'],
          },
        },
      ],
    };
  });

  /** 按登录凭证解析当前用户 (开发模式自动登录; 无效/缺失返回 null) */
  const userOfToken = (token: unknown): AuthUser | null => {
    const t = typeof token === 'string' && token.trim() ? token : null;
    return userFromToken(t);
  };

  /**
   * 进程内调用后端: 与 app.ts 的 HTTP 路由共用 services/api.ts 的同一份实现
   * (api_xxx 函数), 不经 HTTP 往返。用户由每次调用携带的 token 解析 (无状态)。
   */
  async function callBackend(
    method: string,
    path: string,
    body?: unknown,
    token?: unknown,
  ): Promise<{ status: number; data: unknown }> {
    const user = userOfToken(token);
    return api.dispatchApi(method, path, user, body);
  }

  /** 封装 callBackend 结果: 非 2xx 标记错误, 401 提示登录流程 */
  const apiToolResult = async (
    method: string,
    path: string,
    body?: unknown,
    token?: unknown,
  ): Promise<{ content: { type: 'text'; text: string }[]; isError?: boolean }> => {
    const r = await callBackend(method, path, body, token);
    if (r.status === 401) {
      return {
        content: [
          {
            type: 'text',
            text: 'HTTP 401: 凭证缺失或无效。先调用 login_status 查看可用登录方式, 再用 login_start(provider=github|hustapp) + login_finish 获取 token, 并在本次调用中以 token 参数传入 (开发模式下后端自动登录, 无需此步骤)。',
          },
        ],
        isError: true,
      };
    }
    if (r.status >= 400) {
      return {
        content: [{ type: 'text', text: `HTTP ${r.status}: ${JSON.stringify(r.data)}` }],
        isError: true,
      };
    }
    return { content: [{ type: 'text', text: JSON.stringify(r.data, null, 2) }] };
  };

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args } = req.params;
    switch (name) {
      case 'list_docs':
        return {
          content: [
            {
              type: 'text',
              text:
                'RoboFarm 游戏 API 文档章节:\n' +
                ALL_SECTIONS.map((s) => `- ${s}: ${DOC_TITLES[s]}`).join('\n') +
                '\n\n使用 get_doc 获取章节内容, 或直接读取 robofarm://docs/<section> 资源。',
            },
          ],
        };
      case 'get_doc': {
        const section = typeof args?.section === 'string' ? args.section : '';
        if (!ALL_SECTIONS.includes(section)) {
          return {
            content: [
              { type: 'text', text: `未知章节: ${section}。可用章节: ${ALL_SECTIONS.join(', ')}` },
            ],
            isError: true,
          };
        }
        return { content: [{ type: 'text', text: sectionMarkdown(section) }] };
      }
      case 'get_crop': {
        const crop = typeof args?.crop === 'string' ? args.crop : '';
        if (!isCropType(crop)) {
          return {
            content: [
              {
                type: 'text',
                text: `未知作物: ${crop}。可用作物: ${Object.values(CROPS)
                  .map((c) => c.type)
                  .join(', ')}`,
              },
            ],
            isError: true,
          };
        }
        const cfg = CROPS[crop];
        // 特效/特殊机制: 特效是挂在配置上的函数, 无法 JSON 序列化, 因此转换为可读描述。
        const special: string[] = [];
        if (cfg.onGrown) special.push('成熟特效');
        if (cfg.grownUpdate) special.push('成熟后每回合特效');
        if (cfg.growUpdate) special.push('生长特效');
        if (cfg.onHarvested) special.push('收获特效');
        // 重写了 growCycles() (如香菇) → 动态生长周期
        if (cfg.growCycles !== BaseCrop.prototype.growCycles) special.push('动态生长周期');
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  type: cfg.type,
                  name: cfg.name,
                  plantCost: cfg.plantCost,
                  value: cfg.value,
                  growCyclesBase: cfg.growCyclesBase,
                  harvestStages: cfg.harvestStages(),
                  repeatHarvest: cfg.repeatHarvest,
                  harvestEnergyGain: cfg.harvestEnergyGain,
                  thirstCountBase: cfg.thirstCountBase,
                  fertilityCost: cfg.fertilityCost,
                  habitats: plantableTiles(cfg),
                  canPlantDesc: cfg.canPlantDesc,
                  // 特殊机制 (未设置则无)
                  specialMechanisms: special.length > 0 ? special : undefined,
                  description: cfg.description,
                },
                null,
                2,
              ),
            },
          ],
        };
      }
      case 'get_map': {
        const mode = args?.mode;
        if (mode !== 'single' && mode !== 'combat') {
          return {
            content: [
              { type: 'text', text: `未知模式: ${mode}。可用模式: single (单人), combat (竞技)` },
            ],
            isError: true,
          };
        }
        const world = mode === 'single' ? createSingleWorld(0) : createCombatWorld(0);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  mode,
                  width: world.map[0].length,
                  height: world.map.length,
                  tiles: world.map.map((row) => row.map((t) => t.type)),
                  spawns: world.drones.map((d) => ({
                    droneId: d.id,
                    player: d.player,
                    x: d.position[0],
                    y: d.position[1],
                  })),
                  note:
                    mode === 'combat'
                      ? '竞技地图 14x7: 左半为 P1 半场, 右半为左半镜像 (P2 半场); P2 以镜像本地坐标系编程 (自己的半场在左侧)。'
                      : '单人地图 7x7, 出生点 (3,3)。',
                },
                null,
                2,
              ),
            },
          ],
        };
      }
      case 'login_status': {
        const status = authStatus();
        return {
          content: [{ type: 'text', text: JSON.stringify(status.data, null, 2) }],
        };
      }
      case 'login_start': {
        const base = opts.baseUrl ?? '';
        const rawProvider = args?.provider;
        let provider: LoginProvider = 'github';
        if (rawProvider === 'hustapp') provider = 'hustapp';
        else if (rawProvider !== undefined && rawProvider !== 'github') {
          return {
            content: [
              {
                type: 'text',
                text: `未知 provider: ${String(rawProvider)}。可用: github, hustapp`,
              },
            ],
            isError: true,
          };
        }
        const status = authStatus();
        const r = await mcpLoginStart(base, provider);
        const payload = { ...r, providers: status.data };
        if (r.error) {
          const hint =
            provider === 'github'
              ? status.data.providers.hustapp.available
                ? 'GitHub 当前不可用; 请改用 provider=hustapp'
                : 'GitHub 当前不可用, 且 HUSTAPP 未配置/不可用'
              : status.data.providers.github.available
                ? 'HUSTAPP 登录失败; 可改用 provider=github'
                : 'HUSTAPP 登录不可用';
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ ...payload, hint }, null, 2),
              },
            ],
            isError: true,
          };
        }
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(payload, null, 2),
            },
          ],
        };
      }
      case 'login_finish': {
        const state = typeof args?.state === 'string' ? args.state : '';
        const r = mcpLoginFinish(state);
        if ('error' in r) {
          return { content: [{ type: 'text', text: r.error }], isError: true };
        }
        // 无状态凭证: 返回 token 由客户端保存, 之后每次调用以 token 参数传入
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  ok: true,
                  token: r.token,
                  hint: '请保存 token, 需要鉴权的工具调用时作为 token 参数传入',
                },
                null,
                2,
              ),
            },
          ],
        };
      }
      case 'api_call': {
        const method = typeof args?.method === 'string' ? args.method.toUpperCase() : 'GET';
        const path = typeof args?.path === 'string' ? args.path : '';
        if (!path.startsWith('/')) {
          return {
            content: [{ type: 'text', text: 'path 必须是相对路径 (以 / 开头)' }],
            isError: true,
          };
        }
        const res = await callBackend(method, path, args?.body, args?.token);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ status: res.status, data: res.data }, null, 2),
            },
          ],
        };
      }
      // ---- 单人种植 ----
      case 'single_validate': {
        const code = typeof args?.code === 'string' ? args.code : '';
        if (!code.trim()) {
          return {
            content: [{ type: 'text', text: '缺少 code 参数 (玩家 TypeScript 代码)' }],
            isError: true,
          };
        }
        return await apiToolResult('POST', '/single/validate', { code }, args?.token);
      }
      case 'single_validate_status':
        return await apiToolResult('GET', '/single/validate', undefined, args?.token);
      case 'single_history':
        return await apiToolResult('GET', '/single/history', undefined, args?.token);
      case 'single_leaderboard':
        return await apiToolResult('GET', '/single/leaderboard', undefined, args?.token);
      case 'single_replay': {
        const id = Number(args?.id);
        if (!Number.isInteger(id)) {
          return { content: [{ type: 'text', text: '缺少 id 参数 (提交记录 id)' }], isError: true };
        }
        const run = args && Number.isInteger(args.run) ? args.run : 0;
        return await apiToolResult(
          'GET',
          `/single/replay/${id}?run=${run}`,
          undefined,
          args?.token,
        );
      }
      // ---- 限时挑战 / 每周挑战 ----
      case 'limited_current':
        return await apiToolResult('GET', '/limited/current');
      case 'limited_validate': {
        const code = typeof args?.code === 'string' ? args.code : '';
        if (!code.trim()) {
          return {
            content: [{ type: 'text', text: '缺少 code 参数 (玩家 TypeScript 代码)' }],
            isError: true,
          };
        }
        return await apiToolResult('POST', '/limited/validate', { code }, args?.token);
      }
      case 'limited_validate_status': {
        const season =
          typeof args?.season === 'string' && args.season.trim() ? args.season.trim() : '';
        const path = season
          ? `/limited/validate?season=${encodeURIComponent(season)}`
          : '/limited/validate';
        return await apiToolResult('GET', path, undefined, args?.token);
      }
      case 'limited_leaderboard': {
        const season =
          typeof args?.season === 'string' && args.season.trim() ? args.season.trim() : '';
        const path = season
          ? `/limited/leaderboard?season=${encodeURIComponent(season)}`
          : '/limited/leaderboard';
        return await apiToolResult('GET', path, undefined, args?.token);
      }
      case 'limited_history': {
        const season =
          typeof args?.season === 'string' && args.season.trim() ? args.season.trim() : '';
        const path = season
          ? `/limited/history?season=${encodeURIComponent(season)}`
          : '/limited/history';
        return await apiToolResult('GET', path, undefined, args?.token);
      }
      case 'limited_replay': {
        const id = Number(args?.id);
        if (!Number.isInteger(id)) {
          return {
            content: [{ type: 'text', text: '缺少 id 参数 (限时挑战提交记录 id)' }],
            isError: true,
          };
        }
        const run = args && Number.isInteger(args.run) ? args.run : 0;
        return await apiToolResult(
          'GET',
          `/limited/replay/${id}?run=${run}`,
          undefined,
          args?.token,
        );
      }
      // ---- 竞技模式 ----
      case 'combat_state':
        return await apiToolResult('GET', '/combat/state', undefined, args?.token);
      case 'combat_upload': {
        const code = typeof args?.code === 'string' ? args.code : '';
        if (!code.trim()) {
          return {
            content: [{ type: 'text', text: '缺少 code 参数 (出战 TypeScript 代码)' }],
            isError: true,
          };
        }
        return await apiToolResult('POST', '/combat/upload', { code }, args?.token);
      }
      case 'combat_list':
        return await apiToolResult('GET', '/combat/list', undefined, args?.token);
      case 'combat_start': {
        const opponentId = Number(args?.opponentId);
        if (!Number.isInteger(opponentId)) {
          return {
            content: [{ type: 'text', text: '缺少 opponentId 参数 (对手用户 id)' }],
            isError: true,
          };
        }
        return await apiToolResult('POST', '/combat/start', { id: opponentId }, args?.token);
      }
      case 'combat_room':
        return await apiToolResult('GET', '/combat/room');
      case 'combat_history':
        return await apiToolResult('GET', '/combat/history', undefined, args?.token);
      case 'combat_replay': {
        const id = Number(args?.id);
        if (!Number.isInteger(id)) {
          return { content: [{ type: 'text', text: '缺少 id 参数 (对局 id)' }], isError: true };
        }
        return await apiToolResult('GET', `/combat/replay/${id}`, undefined, args?.token);
      }
      default:
        throw new Error(`未知工具: ${name}`);
    }
  });

  // ---- Prompt: 编写玩家代码的模板 ----
  server.setRequestHandler(ListPromptsRequestSchema, async () => ({
    prompts: [
      {
        name: 'write_player_code',
        description: '为 RoboFarm 编写玩家代码的指引模板 (附 API 摘要)',
        arguments: [{ name: 'goal', description: '无人机策略目标 (可选)', required: false }],
      },
    ],
  }));

  server.setRequestHandler(GetPromptRequestSchema, async (req) => {
    if (req.params.name !== 'write_player_code') {
      throw new Error(`未知 Prompt: ${req.params.name}`);
    }
    const goal = (req.params.arguments as Record<string, unknown> | undefined)?.goal;
    return {
      description: 'RoboFarm 玩家代码编写指引',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text:
              '你正在为 RoboFarm 编写玩家程序 (TypeScript)。规则如下:\n' +
              '- 定义入口函数 `function run(droneId: number)`; 每回合对每架无人机调用一次, 返回一个操作类实例或 `null`。\n' +
              '- 可用操作类 (均继承 DroneOperation, 引擎按实例 `type` 字段识别; 参数细节可用 get_doc 查询):\n' +
              DOC_OPERATIONS.map((e) => `  - ${e.name}: ${e.desc.replace(/`/g, '')}`).join('\n') +
              '\n' +
              '- 可用 API: `getSelf()` (含 water/energy) / `getGame()` (含 money) / `getMap()` / `getTile(p)` (含 fertility) / `getCrop(p)` / `getDrone(p)`, 坐标越界返回 null。\n' +
              '- 作物列表 (代码名, 成本/收获/成熟回合/需水/可种地块):\n' +
              cropSummary() +
              '\n' +
              '- 机制: 土地有肥力 (初始 5, 上限 10): 收获扣除作物肥力消耗, 肥力 < 0 → 沙漠化 (转沙地), 肥力 > 上限 → 盐碱化 (转盐碱地, 生长 ×1.5 且浇水 ×2); 无间作奖励; 香菇总周期固定 20 且无需浇水\n' +
              '- 缺水机制: 缺水次数与时机在种植时按生长周期确定性结算: 可缺水的 C-1 个生长回合内均匀分布, 第 k 次在第 round(k*(C-1)/N) 回合; 缺水次数不少于 C-1 时每个生长回合都缺水。\n' +
              '- 移动冲突: 实时对局按 run() 执行耗时更短者优先, 相同时按全局无人机 id 升序; 回放按文件记录的抢先顺序重演。\n' +
              '- 服务器验证: 按当前规则完整执行一局并记录该局分数; 规则完全确定, 服务器结果与本地试玩一致。\n' +
              '- 竞技模式: 自己半场在左侧 (14×7), 对方半场收获进入临时资金池, 返回己方半场入账; 种植不受半场限制 (可到对方半场占位), 铲除仅限己方半场。沙地上生长周期 ×3。\n' +
              '- 限制: 单次 run() 400ms 超时即判负; 禁止网络/异步 API。\n' +
              '- 完整文档可用 get_doc / robofarm://docs/* 获取。\n\n' +
              (goal ? `策略目标: ${String(goal)}\n\n` : '') +
              '请给出完整的 player 代码。',
          },
        },
      ],
    };
  });

  return server;
}

/** 作物文档摘要 (提示词用) */
export function cropSummary(): string {
  return cropDocEntries()
    .map((e) => `- ${e.name} (${e.def.replace(/^代码名: /, '')}): ${e.params?.join('; ')}`)
    .join('\n');
}
