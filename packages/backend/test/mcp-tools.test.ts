import { afterAll, afterEach, beforeAll, describe, expect, it } from 'bun:test';
import { unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { checkGithubHealth, resetGithubHealthForTest } from '../src/github-health';
import { createMcpServer } from '../src/mcp/server';
import { getDb, recordSingleSubmission, resetDbForTest, upsertUserByLogin } from '../src/db';
import { API_DOC_GROUPS, llmTxt } from '@robofarm/shared';

const dbPath = join(tmpdir(), `robofarm-mcp-tools-${process.pid}-${Date.now()}.db`);
const savedEnv = {
  db: process.env.DB_PATH,
  git: process.env.GITHUB_CLIENT_ID,
  hustapp: process.env.HUSTAPP_CLIENT_ID,
};

async function connectedClient(): Promise<{
  client: Client;
  close: () => Promise<void>;
}> {
  const server = createMcpServer({ baseUrl: 'http://api.test' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'mcp-tools-test', version: '1.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

beforeAll(() => {
  process.env.DB_PATH = dbPath;
  resetDbForTest();
});

afterEach(() => {
  resetGithubHealthForTest();
  if (savedEnv.git === undefined) delete process.env.GITHUB_CLIENT_ID;
  else process.env.GITHUB_CLIENT_ID = savedEnv.git;
  if (savedEnv.hustapp === undefined) delete process.env.HUSTAPP_CLIENT_ID;
  else process.env.HUSTAPP_CLIENT_ID = savedEnv.hustapp;
});

afterAll(() => {
  resetDbForTest();
  if (savedEnv.db === undefined) delete process.env.DB_PATH;
  else process.env.DB_PATH = savedEnv.db;
  try {
    unlinkSync(dbPath);
  } catch {
    // ignore
  }
});

describe('MCP 工具登录状态与限时挑战工具', () => {
  it('按 GitHub 连通性探测结果动态描述登录可用性', async () => {
    process.env.GITHUB_CLIENT_ID = 'gh-client';
    delete process.env.HUSTAPP_CLIENT_ID;
    resetGithubHealthForTest();
    await checkGithubHealth(async () => ({ ok: false, error: 'network down' }));

    const { client, close } = await connectedClient();
    try {
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name);
      expect(names).toContain('login_status');
      expect(names).toContain('limited_validate');
      expect(names).toContain('limited_history');
      expect(names).toContain('limited_replay');
      const loginStart = tools.find((t) => t.name === 'login_start')!;
      expect(loginStart.description).toContain('GitHub=不可用');
      expect(loginStart.description).toContain('network down');
      expect(loginStart.description).toContain('provider=hustapp');

      const statusResult = await client.callTool({ name: 'login_status', arguments: {} });
      const statusText = (statusResult.content as { text: string }[])[0].text;
      expect(JSON.parse(statusText).providers.github).toMatchObject({
        configured: true,
        available: false,
        error: 'network down',
      });
      const startResult = await client.callTool({ name: 'login_start', arguments: {} });
      expect(startResult.isError).toBe(true);
      const startText = (startResult.content as { text: string }[])[0].text;
      expect(startText).toContain('GitHub 暂时不可用');
      expect(startText).toContain('HUSTAPP 未配置');
    } finally {
      await close();
    }
  });

  it('MCP limited_history / limited_replay 工具可用 (开发模式)', async () => {
    delete process.env.GITHUB_CLIENT_ID;
    delete process.env.HUSTAPP_CLIENT_ID;
    resetGithubHealthForTest();
    const user = upsertUserByLogin('local-dev');
    const replay = { mode: 'single', maxTurns: 3, players: ['玩家'], rounds: [{ round: 1 }] };
    getDb().prepare('DELETE FROM single_submissions').run();
    recordSingleSubmission(
      user.id,
      'code',
      123,
      null,
      JSON.stringify({ scores: [123], replays: [replay] }),
      'limited',
      'weekly-season-test',
    );
    const id = (getDb().prepare('SELECT id FROM single_submissions').get() as { id: number }).id;

    const { client, close } = await connectedClient();
    try {
      const historyResult = await client.callTool({
        name: 'limited_history',
        arguments: { token: 'dev', season: 'weekly-season-test' },
      });
      expect(historyResult.isError).not.toBe(true);
      const history = JSON.parse((historyResult.content as { text: string }[])[0].text);
      expect(history.entries).toHaveLength(1);
      expect(history.entries[0]).toMatchObject({ id, seasonId: 'weekly-season-test', runs: [123] });

      const replayResult = await client.callTool({
        name: 'limited_replay',
        arguments: { id, token: 'dev' },
      });
      expect(replayResult.isError).not.toBe(true);
      expect(JSON.parse((replayResult.content as { text: string }[])[0].text)).toEqual(replay);
    } finally {
      await close();
    }
  });

  it('后端 API 文档与 llms.txt 包含限时挑战回放与 MCP 登录状态', () => {
    const doc = llmTxt('http://api.test');
    expect(doc).toContain('/limited/history');
    expect(doc).toContain('/limited/replay/:id');
    expect(doc).toContain('login_status');
    expect(doc).toContain('login_start(provider=github|hustapp)');
    expect(doc).toContain('MCP 登录 (GitHub / HUSTAPP)');
    expect(API_DOC_GROUPS.some((g) => g.id === 'limited')).toBe(true);
  });

  it('探测恢复后工具描述指示 GitHub 可用', async () => {
    process.env.GITHUB_CLIENT_ID = 'gh-client';
    resetGithubHealthForTest();
    await checkGithubHealth(async () => ({ ok: true, error: null }));
    const { client, close } = await connectedClient();
    try {
      const { tools } = await client.listTools();
      const loginStart = tools.find((t) => t.name === 'login_start')!;
      expect(loginStart.description).toContain('GitHub=可用');
    } finally {
      await close();
    }
  });
});
