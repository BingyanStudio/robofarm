// 农业入门关卡: 复用 GameRunner, 增加目标说明、提示与通关判定。
import {
  GameController,
  compilePlayerCode,
  createTutorialWorld,
  evaluateTutorialGoal,
  nextMainTutorialLevel,
  tutorialLevel,
  tutorialUnlocked,
  DOC_OPERATIONS,
  DOC_FUNCTIONS,
} from '@robofarm/shared';
import type { GameEvent, GameResult, TutorialGoalResult } from '@robofarm/shared';
import { BrowserProgram } from '../core/browser-program';
import { GameRunner } from '../core/game-runner';
import { createEditor } from '../ui/editor';
import { el, button, modal, toast, setTopbarBack } from '../ui/ui';
import { icon } from '../ui/icon';
import { setTopActions } from '../ui/topbar-state';
import { openApiDoc } from '../docs/quick-index';
import {
  loadTutorialCode,
  loadTutorialProgress,
  markTutorialCompleted,
  resetTutorialCode,
  saveTutorialCode,
} from '../core/tutorial-progress';

export function tutorialScreen(root: HTMLElement, params: URLSearchParams): (() => void) | void {
  const found = tutorialLevel(params.get('level'));
  root.replaceChildren();
  setTopbarBack('#/single/learn', '返回关卡选择');
  if (!found) {
    setTopActions([button('返回关卡树', () => (location.hash = '#/single/learn'))]);
    root.append(el('p', { class: 'hint', text: '关卡不存在。' }));
    return;
  }
  const level = found;

  setTopActions([
    button('重置代码', () => {
      resetTutorialCode(level.id);
      editor.setValue(level.starterCode);
      toast('已恢复初始代码');
    }),
    button('返回关卡树', () => (location.hash = '#/single/learn')),
  ]);

  const lockBar = el('div', { class: 'editor-lock-bar', style: 'display:none' }, [
    el('span', {}, [icon('lock', 14), document.createTextNode(' 游戏进行中, 代码已锁定')]),
    button('停止游戏', () => runner.stopForEdit(), { class: 'btn btn-small' }),
  ]);

  let simulationResult: { passed: boolean; results: TutorialGoalResult[] } | null = null;
  let simulationError: string | null = null;

  const runner = new GameRunner({
    title: `农业入门 · ${level.title}`,
    previewWorld: () => createTutorialWorld(level),
    buildGame: async (log) => {
      const compiled = await compilePlayerCode(editor.getValue());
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
      const controller = new GameController({
        mode: 'single',
        players: [{ name: '玩家', frame: 'normal', program }],
        maxTurns: level.maxTurns,
        worldFactory: () => createTutorialWorld(level),
      });
      return { controller, programs: [program] };
    },
    setEditorLocked: (locked) => {
      editor.setReadOnly(locked);
      lockBar.style.display = locked ? 'flex' : 'none';
    },
    gameStartLog: `[系统] 关卡开始: ${level.title}`,
    playerNames: ['玩家'],
    precompute: true,
    showCornerCoords: level.id === 'move',
    onSimulated: (result: GameResult, events: GameEvent[]) => {
      simulationError = result.type === 'error' ? result.message : null;
      if (result.type === 'error') {
        simulationResult = null;
        return;
      }
      simulationResult = evaluateTutorialGoal(level, events);
      if (simulationResult.passed) markTutorialCompleted(level.id);
    },
    onEnd: (result) => handleEnd(result),
  });

  const brief = el('div', { class: 'tutorial-brief' }, [
    el('div', { class: 'tutorial-objective' }, [
      el('span', { class: 'tutorial-objective-label', text: '本关目标' }),
      el('span', { class: 'tutorial-objective-text', text: level.objective }),
    ]),
    el(
      'div',
      { class: 'tutorial-apis' },
      level.newApis.map((api) => {
        const ref = tutorialApiRef(api);
        return ref
          ? el('button', {
              class: 'tutorial-api tutorial-api-link',
              text: api,
              onClick: () => openApiDoc(ref),
            })
          : el('code', { class: 'tutorial-api', text: api });
      }),
    ),
    el('details', { class: 'tutorial-hints' }, [
      el('summary', { text: '提示' }),
      el(
        'ul',
        {},
        level.hints.map((hint) => el('li', {}, [hintContent(hint)])),
      ),
    ]),
  ]);

  runner.layout.editorHost.append(brief, lockBar);
  const editor = createEditor(runner.layout.editorHost, {
    initial: loadTutorialCode(level.id) ?? level.starterCode,
    onChange: (value) => saveTutorialCode(level.id, value),
  });
  root.append(runner.layout.root);

  // 离开页面时由路由调用 cleanup 释放 worker 与编辑器。
  const cleanup = (): void => {
    editor.destroy();
    runner.dispose();
  };

  function handleEnd(result: GameResult): void {
    if (result.type === 'error' || simulationError) {
      runner.statusText.textContent = '关卡中止';
      runner.log(
        `[错误] ${simulationError ?? (result.type === 'error' ? result.message : '程序执行失败')}`,
      );
      showError(simulationError ?? (result.type === 'error' ? result.message : '程序执行失败'));
      return;
    }
    if (!simulationResult) {
      showFailure([]);
      return;
    }
    if (simulationResult.passed) {
      runner.statusText.textContent = `关卡完成 · ${level.title}`;
      runner.log(`[系统] 通关: ${level.title}`);
      showSuccess();
    } else {
      runner.statusText.textContent = '目标未完成';
      runner.log('[系统] 目标未完成, 可以修改代码后重试');
      showFailure(simulationResult.results);
    }
  }

  function retry(): void {
    void runner.stopForEdit();
  }

  function showSuccess(): void {
    const completed = loadTutorialProgress();
    const next = nextMainTutorialLevel(level.id, completed);
    const body = el('div', {}, [
      el('p', { text: `恭喜完成「${level.title}」!` }),
      el('p', { class: 'hint', text: '可以继续下一关, 或回到关卡树挑战选修内容。' }),
      el('div', { class: 'row' }, [
        ...(next && tutorialUnlocked(next, completed)
          ? [
              button(
                '下一关',
                () => {
                  m.close();
                  location.hash = `#/single/learn?level=${encodeURIComponent(next.id)}`;
                },
                { class: 'btn btn-start' },
              ),
            ]
          : []),
        button(
          '返回关卡树',
          () => {
            m.close();
            location.hash = '#/single/learn';
          },
          { class: 'btn' },
        ),
        button(
          '再试一次',
          () => {
            m.close();
            retry();
          },
          { class: 'btn' },
        ),
      ]),
    ]);
    const m = modal('关卡完成', body);
  }

  function showFailure(results: TutorialGoalResult[]): void {
    const body = el('div', {}, [
      el('p', { text: '本关目标尚未完成。' }),
      ...(results.length > 0
        ? [
            el(
              'ul',
              { class: 'tutorial-fail-list' },
              results.map((r) =>
                el('li', {
                  class: r.passed ? 'done' : '',
                  text: `${r.passed ? '已完成' : '未完成'}: ${r.label}`,
                }),
              ),
            ),
          ]
        : [el('p', { class: 'hint', text: '请先开始游戏并尝试完成目标。' })]),
      el('div', { class: 'row' }, [
        button(
          '修改代码重试',
          () => {
            m.close();
            retry();
          },
          { class: 'btn btn-start' },
        ),
        button(
          '返回关卡树',
          () => {
            m.close();
            location.hash = '#/single/learn';
          },
          { class: 'btn' },
        ),
      ]),
    ]);
    const m = modal('目标未完成', body);
  }

  function showError(message: string): void {
    const body = el('div', {}, [
      el('p', { text: message }),
      el('div', { class: 'row' }, [
        button(
          '修改代码重试',
          () => {
            m.close();
            retry();
          },
          { class: 'btn btn-start' },
        ),
        button(
          '返回关卡树',
          () => {
            m.close();
            location.hash = '#/single/learn';
          },
          { class: 'btn' },
        ),
      ]),
    ]);
    const m = modal('程序中止', body);
  }

  return cleanup;
}

const OP_NAMES = new Set(DOC_OPERATIONS.map((e) => e.name));
const FN_NAMES = new Set(DOC_FUNCTIONS.map((e) => e.name.split('(')[0]));

/** 从“本关新 API”文本推导文档锚点 (只链接能对应到文档条目的名称)。 */
function tutorialApiRef(text: string): string | null {
  const op = /\bnew\s+([A-Z][A-Za-z]+)/.exec(text);
  if (op && OP_NAMES.has(op[1])) return `doc-${op[1]}`;
  const fn = /\b(getSelf|getGame|getMap|getTile|getCrop|getDrone|getWeather)\b/.exec(text);
  return fn && FN_NAMES.has(fn[1]) ? `doc-${fn[1]}` : null;
}

/** 把提示文本中的 API 名称渲染为可点击链接 (操作/作物打开快速索引, 其它打开完整手册)。 */
function hintContent(text: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  const re = /(new\s+[A-Z][A-Za-z]+|getSelf|getGame|getMap|getTile|getCrop|getDrone|getWeather)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const start = m.index ?? 0;
    if (start > last) frag.append(document.createTextNode(text.slice(last, start)));
    const token = m[0];
    const ref = tutorialApiRef(token);
    if (ref) {
      frag.append(
        el('button', {
          class: 'tutorial-inline-link',
          text: token,
          onClick: () => openApiDoc(ref),
        }),
      );
    } else {
      frag.append(document.createTextNode(token));
    }
    last = start + token.length;
  }
  if (last < text.length) frag.append(document.createTextNode(text.slice(last)));
  return frag;
}
