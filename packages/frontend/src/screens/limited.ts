// 限时挑战游戏页 (每周挑战 / 特殊活动): 地图、500 回合天气与验证提交。
import {
  createSingleWorldFromMap,
  compilePlayerCode,
  type GameResult,
  type LimitedChallengeCurrent,
  type LimitedChallengeSnapshot,
  type ReplayFile,
  GameController,
  ReplayRecorder,
  WEATHER_LABELS,
  weatherAt,
} from '@robofarm/shared';
import { BrowserProgram } from '../core/browser-program';
import { GameRunner } from '../core/game-runner';
import { DEFAULT_CODE } from '../core/game-layout';
import { api, fetchUser } from '../core/net';
import { createEditor } from '../ui/editor';
import { button, downloadJson, el, modal, setTopbarBack, sleep, toast } from '../ui/ui';
import { setTopActions } from '../ui/topbar-state';
import { icon } from '../ui/icon';
import { createWeatherBar } from '../ui/weather-bar';
import { medalBadge } from '../ui/medal';

const CODE_KEY = 'robofarm.limited';

function fmt(ts: number): string {
  try {
    return new Date(ts).toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      hour12: false,
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(ts).toLocaleString();
  }
}

export function limitedScreen(root: HTMLElement): () => void {
  root.replaceChildren();
  setTopbarBack('#/single', '返回单人模式');
  setTopActions([]);
  let disposed = false;
  let cleanup: (() => void) | null = null;

  const load = async (): Promise<void> => {
    root.replaceChildren(el('p', { class: 'hint limited-loading', text: '正在获取限时挑战…' }));
    let data: LimitedChallengeCurrent | null = null;
    try {
      const res = await api.get('/limited/current');
      if (res.status === 200) data = res.data as LimitedChallengeCurrent;
    } catch {
      data = null;
    }
    if (disposed) return;
    if (!data) {
      root.replaceChildren(
        el('div', { class: 'limited-status-page' }, [
          el('h2', { text: '无法获取限时挑战信息' }),
          el('p', { class: 'hint', text: '请稍后重试。' }),
          button('重试', () => void load(), { class: 'btn' }),
        ]),
      );
      return;
    }
    if (data.status !== 'active' || !data.challenge) {
      const closing = data.status === 'closing';
      root.replaceChildren(
        el('div', { class: 'limited-status-page' }, [
          el('h2', { text: closing ? '本周挑战已关闭' : '限时挑战即将开始' }),
          el('p', {
            class: 'hint',
            text: closing
              ? '正在结算排行榜与奖牌，请稍候…'
              : data.nextStartAt
                ? `下一期预计开始时间: ${fmt(data.nextStartAt)}`
                : '敬请期待下一期挑战。',
          }),
          button('刷新', () => void load(), { class: 'btn' }),
        ]),
      );
      return;
    }
    mountGame(data.challenge);
  };

  function mountGame(challenge: LimitedChallengeSnapshot): void {
    root.replaceChildren();
    const maxTurns = challenge.maxTurns;
    const weather = challenge.weather.length ? challenge.weather : Array(maxTurns).fill('clear');
    const createWorld = () => createSingleWorldFromMap(challenge.map, maxTurns, weather);
    const weatherBar = createWeatherBar(weather, maxTurns);
    const weatherStatus = el('div', { class: 'weather-status-text' });
    const updateWeatherStatus = (turn: number): void => {
      const weatherType = weatherAt(weather, Math.max(1, turn));
      weatherStatus.textContent = `天气: ${WEATHER_LABELS[weatherType]}`;
      weatherStatus.className = `weather-status-text weather-text-${weatherType}`;
    };

    let recorder: ReplayRecorder | null = null;
    let replayFile: ReplayFile | null = null;
    const editorRef: { value: ReturnType<typeof createEditor> | null } = { value: null };

    const lockBar = el('div', { class: 'editor-lock-bar', style: 'display:none' }, [
      el('span', {}, [icon('lock', 14), document.createTextNode(' 游戏进行中, 代码已锁定')]),
      button('停止游戏', () => runner.stopForEdit(), { class: 'btn btn-small' }),
    ]);

    const runner = new GameRunner({
      title: `限时挑战 · ${challenge.title} · ${fmt(challenge.startAt)} ~ ${fmt(challenge.endAt)}`,
      previewWorld: createWorld,
      buildGame: async (log) => {
        const compiled = await compilePlayerCode(editorRef.value!.getValue());
        if (!compiled.ok) {
          for (const e of compiled.errors) {
            log(`[编译错误]${e.line ? ` 第 ${e.line} 行` : ''}: ${e.message}`);
          }
          return null;
        }
        let program: BrowserProgram;
        try {
          program = await BrowserProgram.create(compiled.js);
        } catch (err) {
          log(`[错误] ${err instanceof Error ? err.message : String(err)}`);
          return null;
        }
        recorder = new ReplayRecorder();
        replayFile = null;
        const controller = new GameController({
          mode: 'single',
          players: [{ name: '玩家', frame: 'normal', program: recorder.wrap(program, 0) }],
          maxTurns,
          worldFactory: createWorld,
        });
        return { controller, programs: [program] };
      },
      setEditorLocked: (locked) => {
        editorRef.value!.setReadOnly(locked);
        lockBar.style.display = locked ? 'flex' : 'none';
      },
      gameStartLog: `[系统] 开始限时挑战: ${challenge.title}`,
      playerNames: ['玩家'],
      precompute: true,
      onTurn: (events, round, arbitration) => recorder?.afterStep(events, round, arbitration),
      onDisplayTurn: (turn) => {
        weatherBar.setTurn(turn);
        updateWeatherStatus(turn);
      },
      onEnd: (result) => handleEnd(result),
    });

    runner.layout.canvasHost.parentElement?.insertBefore(weatherBar.el, runner.layout.canvasHost);
    runner.layout.statusHost.classList.add('has-weather');
    runner.layout.statusHost.append(weatherStatus);
    updateWeatherStatus(0);
    runner.layout.editorHost.append(lockBar);
    const editor = createEditor(runner.layout.editorHost, {
      initial: localStorage.getItem(CODE_KEY) ?? DEFAULT_CODE,
      onChange: (v) => localStorage.setItem(CODE_KEY, v),
    });
    editorRef.value = editor;

    setTopActions([
      button('排行榜', () => showLeaderboard(challenge.id), { class: 'btn btn-gold' }),
    ]);
    root.append(runner.layout.root);
    cleanup = () => runner.dispose();

    async function handleEnd(result: GameResult): Promise<void> {
      if (result.type === 'finished') {
        const money = result.scores[0]?.money ?? 0;
        runner.statusText.textContent = `对局结束 · 金钱 ${money}`;
        runner.log(`[系统] 对局结束, 最终金钱: ${money}`);
        if (recorder) {
          replayFile = recorder.buildFile({
            mode: 'single',
            maxTurns,
            players: ['玩家'],
            challengeId: 'limited',
            seasonId: challenge.id,
            challenge,
            result: { type: 'finished', money: [money] },
          });
        }
        const body = el('div', {}, [
          el('p', { text: `最终金钱: ${money}` }),
          el('p', { class: 'hint', text: '本地得分仅供参考, 提交后由服务器验证计分' }),
        ]);
        const m = modal('对局结束', body);
        const actions = [button('提交成绩', () => void submitScore(m))];
        if (replayFile) {
          actions.push(
            button('保存回放', () => downloadJson(replayFile!, 'robofarm-replay-limited.json'), {
              class: 'btn btn-gold',
            }),
          );
        }
        body.append(el('div', { class: 'row' }, actions));
      } else {
        runner.statusText.textContent = '对局中止';
        runner.log(`[错误] ${result.message}`);
        modal('对局中止', el('p', { text: result.message }));
      }
    }

    async function submitScore(m: { close: () => void }): Promise<void> {
      const user = await fetchUser();
      if (!user) {
        toast('请先登录 (右上角)');
        return;
      }
      const res = await api.post('/limited/validate', { code: editor.getValue() });
      if (res.status !== 200) {
        toast(res.data?.error ?? '提交失败');
        return;
      }
      m.close();
      const seasonId = String(res.data?.seasonId ?? challenge.id);
      toast('已提交, 服务器验证中…');
      for (let i = 0; i < 120; i++) {
        await sleep(1000);
        const { data } = await api.get(`/limited/validate?season=${encodeURIComponent(seasonId)}`);
        if (!data || data.busy) continue;
        if (data.error) toast(`验证失败: ${data.error}`);
        else toast(`验证完成, 得分: ${data.score}`);
        return;
      }
      toast('验证超时, 请稍后查询');
    }
  }

  function showLeaderboard(seasonId: string): void {
    void (async () => {
      const { data } = await api.get(`/limited/leaderboard?season=${encodeURIComponent(seasonId)}`);
      const entries = (data?.entries ?? []) as {
        name: string;
        score: number;
        me?: boolean;
        rank: number;
      }[];
      const body = el('div', { class: 'limited-leaderboard' });
      if (entries.length === 0) {
        body.append(el('p', { class: 'hint', text: '暂无排行数据' }));
      } else {
        for (const e of entries) {
          body.append(
            el('div', { class: 'limited-lb-row' + (e.me ? ' me' : '') }, [
              el('span', { class: 'limited-lb-rank', text: `${e.rank}` }),
              e.rank <= 3
                ? medalBadge(e.rank === 1 ? 'gold' : e.rank === 2 ? 'silver' : 'bronze', true)
                : el('span'),
              el('span', { class: 'limited-lb-name', text: e.name }),
              el('span', { class: 'limited-lb-score', text: `¥${e.score}` }),
            ]),
          );
        }
      }
      modal(`排行榜 · ${data?.title ?? '限时挑战'}`, body);
    })();
  }

  void load();
  return () => {
    disposed = true;
    cleanup?.();
  };
}
