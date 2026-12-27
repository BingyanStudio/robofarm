// 手册示例小场景播放器: 使用 shared 的权威模拟结果 + Renderer/GameView 循环播放。
import {
  docSceneById,
  docSceneCodeFor,
  simulateDocScene,
  type DocScene,
  type SimulatedDocScene,
} from '@robofarm/shared';
import { Renderer } from '../core/renderer';
import { GameView } from '../core/game-layout';
import { el, button } from '../ui/ui';
import { copyToClipboard } from './doc-format';
import { mountSceneCode } from './scene-code';

const sceneCache = new Map<string, Promise<SimulatedDocScene>>();

function loadScene(scene: DocScene): Promise<SimulatedDocScene> {
  let p = sceneCache.get(scene.id);
  if (!p) {
    p = simulateDocScene(scene);
    sceneCache.set(scene.id, p);
  }
  return p;
}

export interface ScenePlayerHandle {
  el: HTMLElement;
  dispose(): void;
}

export function mountScenePlayer(
  sceneId: string,
  docId?: string,
  opts: { showCode?: boolean } = {},
): ScenePlayerHandle {
  const scene = docSceneById(sceneId);
  if (!scene) {
    const empty = el('div', { class: 'doc-scene doc-scene-missing', text: '示例场景加载失败' });
    return { el: empty, dispose: () => undefined };
  }

  const cols = scene.world.map[0]?.length ?? 1;
  const rows = scene.world.map.length;
  const canvas = el('canvas', { class: 'doc-scene-canvas' }) as HTMLCanvasElement;
  const canvasWrap = el('div', { class: 'doc-scene-canvas-wrap' }, [canvas]);
  canvasWrap.style.aspectRatio = `${cols} / ${rows}`;
  const title = el('div', { class: 'doc-scene-title', text: scene.title });
  const caption = el('figcaption', { class: 'doc-scene-caption', text: scene.caption });
  const reducedMotion =
    typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let paused = reducedMotion;
  const playBtn = button(reducedMotion ? '播放' : '暂停', () => togglePlay(), {
    class: 'btn btn-small doc-scene-toggle',
  });
  const head = el('div', { class: 'doc-scene-head' }, [title, playBtn]);
  const snippet = opts.showCode === false ? null : docSceneCodeFor(scene, docId);
  let code: ReturnType<typeof mountSceneCode> | null = null;
  const sceneSide = el('div', { class: 'doc-scene-side' }, [canvasWrap, caption]);
  const bodyChildren: HTMLElement[] = [sceneSide];
  if (snippet) {
    const copyBtn = button('复制', () => copyToClipboard(snippet.code, copyBtn), {
      class: 'btn btn-small doc-scene-copy',
      type: 'button',
    });
    code = mountSceneCode(snippet.code, snippet.highlightLines);
    bodyChildren.push(
      el('div', { class: 'doc-scene-code' }, [
        el('div', { class: 'doc-scene-code-head' }, [
          el('span', { class: 'doc-scene-code-title', text: '示例代码 · TypeScript' }),
          copyBtn,
        ]),
        code.el,
      ]),
    );
  }
  const body = el('div', { class: 'doc-scene-body' + (snippet ? '' : ' no-code') }, bodyChildren);
  const root = el('figure', { class: 'doc-scene' + (snippet ? '' : ' doc-scene--no-code') }, [
    head,
    body,
  ]);

  // 允许悬停查看地块/作物/无人机信息 (禁用缩放/Pan, 保持小窗口固定构图)
  const renderer = new Renderer(canvas, { allowZoom: false, fitFactor: 1 });
  const view = new GameView({
    renderer,
    onStatus: () => undefined,
    onLog: () => undefined,
    onEnd: () => undefined,
  });

  let disposed = false;
  let sim: SimulatedDocScene | null = null;
  let visible = true;
  let wakeSleep: (() => void) | null = null;
  const waiters: (() => void)[] = [];

  function wakeAll(): void {
    while (waiters.length) waiters.shift()!();
    wakeSleep?.();
    wakeSleep = null;
  }

  function togglePlay(): void {
    paused = !paused;
    playBtn.textContent = paused ? '播放' : '暂停';
    if (!paused) wakeAll();
    else wakeSleep?.();
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        wakeSleep = null;
        resolve();
      }, ms);
      wakeSleep = () => {
        window.clearTimeout(timer);
        wakeSleep = null;
        resolve();
      };
    });
  }

  function waitUntilRunning(): Promise<void> {
    if (disposed || (!paused && visible)) return Promise.resolve();
    return new Promise((resolve) => waiters.push(resolve));
  }

  async function loop(): Promise<void> {
    while (!disposed) {
      await waitUntilRunning();
      if (disposed || !sim) return;
      for (const events of sim.turns) {
        if (disposed) return;
        await waitUntilRunning();
        if (disposed) return;
        view.apply(events);
        await sleep(760);
      }
      await sleep(1300);
      if (disposed || !sim) return;
      await waitUntilRunning();
      if (disposed) return;
      view.apply([{ type: 'snapshot', state: sim.initial }]);
      await sleep(120);
    }
  }

  let io: IntersectionObserver | null = null;
  if (typeof IntersectionObserver !== 'undefined') {
    io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          visible = entry.isIntersecting;
          if (visible) wakeAll();
        }
      },
      { threshold: 0.05 },
    );
    io.observe(root);
  }

  void loadScene(scene).then((data) => {
    if (disposed) return;
    sim = data;
    view.apply([{ type: 'snapshot', state: sim.initial }]);
    void loop();
  });

  const handle: ScenePlayerHandle = {
    el: root,
    dispose() {
      if (disposed) return;
      disposed = true;
      wakeAll();
      io?.disconnect();
      code?.destroy();
      renderer.dispose();
    },
  };
  return handle;
}
