// 农业入门关卡树: 分层展开布局 + 拖拽平移 + SVG 正交前置连线。
import {
  MAIN_TUTORIAL_LEVELS,
  TUTORIAL_LEVELS,
  TUTORIAL_LEVEL_MAP,
  tutorialUnlocked,
} from '@robofarm/shared';
import type { TutorialLevel } from '@robofarm/shared';
import { el, button, modal, toast, setTopbarBack } from '../ui/ui';
import { setTopActions } from '../ui/topbar-state';
import { loadTutorialProgress, resetTutorialProgress } from '../core/tutorial-progress';

const CELL_W = 224;
const CELL_H = 132;
const GAP_X = 112;
const GAP_Y = 84;
const CORNER_R = 12;
const INITIAL_MARGIN = 24;
const SVG_NS = 'http://www.w3.org/2000/svg';

interface Edge {
  from: TutorialLevel;
  to: TutorialLevel;
}

export function learnScreen(root: HTMLElement): void {
  root.replaceChildren();
  setTopbarBack('#/single', '返回单人模式');
  const completed = loadTutorialProgress();
  const done = MAIN_TUTORIAL_LEVELS.filter((level) => completed.has(level.id)).length;
  const total = MAIN_TUTORIAL_LEVELS.length;

  setTopActions([button('重置进度', () => confirmReset(), { class: 'btn btn-small' })]);

  const maxCol = Math.max(...TUTORIAL_LEVELS.map((l) => l.column));
  const maxRow = Math.max(...TUTORIAL_LEVELS.map((l) => l.row));
  const treeW = (maxCol + 1) * CELL_W + maxCol * GAP_X;
  const treeH = (maxRow + 1) * CELL_H + maxRow * GAP_Y;

  const tree = el('div', {
    class: 'learn-tree',
    style: `width:${treeW}px;height:${treeH}px`,
  });
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'learn-links');
  svg.setAttribute('width', String(treeW));
  svg.setAttribute('height', String(treeH));
  svg.setAttribute('viewBox', `0 0 ${treeW} ${treeH}`);
  tree.append(svg);

  const pos = (level: TutorialLevel): { x: number; y: number } => ({
    x: level.column * (CELL_W + GAP_X),
    y: level.row * (CELL_H + GAP_Y),
  });

  // 同一条列间通道里的线使用不同横向位置, 避免多条线重叠成一条粗线。
  const edges: Edge[] = [];
  for (const level of TUTORIAL_LEVELS) {
    for (const preId of level.prerequisites) {
      const pre = TUTORIAL_LEVEL_MAP[preId];
      if (pre) edges.push({ from: pre, to: level });
    }
  }
  const byGap = new Map<number, Edge[]>();
  for (const edge of edges) {
    const list = byGap.get(edge.from.column) ?? [];
    list.push(edge);
    byGap.set(edge.from.column, list);
  }
  for (const list of byGap.values()) {
    list.forEach((edge, i) => {
      const frac = list.length === 1 ? 0.5 : 0.28 + (0.44 * i) / (list.length - 1);
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', connectorPath(edge.from, edge.to, pos, frac));
      const cls = ['learn-link'];
      if (completed.has(edge.from.id)) cls.push('done');
      if (edge.to.optional) cls.push('optional');
      path.setAttribute('class', cls.join(' '));
      svg.append(path);
    });
  }

  for (const level of TUTORIAL_LEVELS) {
    tree.append(levelNode(level, completed));
  }

  const viewport = el('div', { class: 'learn-tree-scroll' }, [tree]);
  let tx = INITIAL_MARGIN;
  let ty = INITIAL_MARGIN;
  const applyTransform = (): void => {
    tree.style.transform = `translate(${tx}px, ${ty}px)`;
  };
  const resetView = (): void => {
    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    tx = treeW + INITIAL_MARGIN * 2 <= vw ? (vw - treeW) / 2 : INITIAL_MARGIN;
    ty = treeH + INITIAL_MARGIN * 2 <= vh ? (vh - treeH) / 2 : INITIAL_MARGIN;
    applyTransform();
  };

  // 任意拖拽 (鼠标 / 触摸), 不使用滚动条。
  let dragging = false;
  let dragMoved = false;
  let suppressClick = false;
  let pointerId: number | null = null;
  let captured = false;
  let startX = 0;
  let startY = 0;
  let startTx = 0;
  let startTy = 0;
  viewport.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    suppressClick = false;
    dragging = true;
    dragMoved = false;
    pointerId = e.pointerId;
    captured = false;
    startX = e.clientX;
    startY = e.clientY;
    startTx = tx;
    startTy = ty;
    // 不在这里 capture: 否则普通点击的 click 目标会变成画布, 关卡按钮收不到点击。
  });
  viewport.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!dragMoved && Math.abs(dx) + Math.abs(dy) <= 4) return;
    dragMoved = true;
    if (!captured && pointerId !== null) {
      captured = true;
      viewport.setPointerCapture(pointerId);
      viewport.classList.add('dragging');
    }
    tx = startTx + dx;
    ty = startTy + dy;
    applyTransform();
  });
  const endDrag = (): void => {
    if (!dragging) return;
    dragging = false;
    if (captured && pointerId !== null && viewport.hasPointerCapture(pointerId)) {
      viewport.releasePointerCapture(pointerId);
    }
    captured = false;
    pointerId = null;
    viewport.classList.remove('dragging');
    if (dragMoved) suppressClick = true;
  };
  viewport.addEventListener('pointerup', endDrag);
  viewport.addEventListener('pointercancel', endDrag);
  viewport.addEventListener('pointerleave', () => {
    if (dragging && !captured) endDrag();
  });
  viewport.addEventListener(
    'click',
    (e) => {
      if (!suppressClick) return;
      suppressClick = false;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );

  root.append(
    el('div', { class: 'learn-page' }, [
      el('div', { class: 'learn-head' }, [
        el('div', {}, [
          el('h1', { class: 'learn-title', text: '农业入门' }),
          el('p', {
            class: 'learn-sub',
            text: '拖拽画布查看完整关卡树; 完成前置关卡后解锁后续内容, 选修关不计入主线进度。',
          }),
        ]),
        el('div', { class: 'learn-head-right' }, [
          el('span', { class: 'learn-progress-text', text: `主线进度 ${done} / ${total}` }),
          button('重置视图', () => resetView(), { class: 'btn btn-small' }),
          button('返回单人模式', () => (location.hash = '#/single'), { class: 'btn btn-small' }),
        ]),
      ]),
      el('div', { class: 'learn-legend' }, [
        legend('done', '已完成'),
        legend('available', '可挑战'),
        legend('locked', '未解锁'),
        legend('optional', '选修'),
      ]),
      viewport,
    ]),
  );
  requestAnimationFrame(resetView);
}

/** 正交连线: 在来源列右侧的通道内转折, 避免穿过关卡卡片。 */
function connectorPath(
  from: TutorialLevel,
  to: TutorialLevel,
  pos: (level: TutorialLevel) => { x: number; y: number },
  frac: number,
): string {
  const a = pos(from);
  const b = pos(to);
  const x1 = a.x + CELL_W;
  const y1 = a.y + CELL_H / 2;
  const x2 = b.x;
  const y2 = b.y + CELL_H / 2;
  if (Math.abs(y1 - y2) < 0.5) return `M ${x1} ${y1} H ${x2}`;
  // 非相邻列的长连线从目标侧通道转折, 避免横穿中间列的关卡卡片。
  const mx = x2 - GAP_X * (1 - frac);
  const sign = y2 > y1 ? 1 : -1;
  const r = Math.min(CORNER_R, Math.abs(y2 - y1) / 2, Math.abs(mx - x1), Math.abs(x2 - mx));
  return [
    `M ${x1} ${y1}`,
    `H ${mx - r}`,
    `Q ${mx} ${y1} ${mx} ${y1 + sign * r}`,
    `V ${y2 - sign * r}`,
    `Q ${mx} ${y2} ${mx + r} ${y2}`,
    `H ${x2}`,
  ].join(' ');
}

function legend(cls: string, label: string): HTMLElement {
  return el('span', { class: 'learn-legend-item' }, [
    el('span', { class: `learn-legend-dot ${cls}` }),
    el('span', { text: label }),
  ]);
}

function levelNode(level: TutorialLevel, completed: Set<string>): HTMLElement {
  const isDone = completed.has(level.id);
  const unlocked = tutorialUnlocked(level, completed);
  const status = isDone ? 'done' : unlocked ? 'available' : 'locked';
  const classes = ['learn-node', status];
  if (level.optional) classes.push('optional');

  const missing = level.prerequisites
    .filter((id) => !completed.has(id))
    .map((id) => TUTORIAL_LEVEL_MAP[id]?.title ?? id);

  const children: (Node | string)[] = [
    el('div', { class: 'learn-node-top' }, [
      el('span', {
        class: 'learn-node-chapter',
        text: level.chapter + (level.optional ? ' · 选修' : ''),
      }),
      el('span', {
        class: 'learn-node-status',
        text: isDone ? '已完成' : unlocked ? '可挑战' : '未解锁',
      }),
    ]),
    el('span', { class: 'learn-node-title', text: level.title }),
    el('span', { class: 'learn-node-desc', text: level.objective }),
  ];
  if (!unlocked) {
    children.push(el('span', { class: 'learn-node-lock', text: `需要: ${missing.join(' / ')}` }));
  }
  return el(
    'button',
    {
      class: classes.join(' '),
      style: `left:${level.column * (CELL_W + GAP_X)}px;top:${level.row * (CELL_H + GAP_Y)}px;width:${CELL_W}px;height:${CELL_H}px`,
      onClick: () => {
        if (!unlocked) {
          toast(`先完成前置关卡: ${missing.join('、')}`);
          return;
        }
        location.hash = `#/single/learn?level=${encodeURIComponent(level.id)}`;
      },
    },
    children,
  );
}

function confirmReset(): void {
  const body = el('div', {}, [
    el('p', { text: '确定重置农业入门进度吗?' }),
    el('p', { class: 'hint', text: '已完成的关卡与解锁状态会被清空, 每关保存的代码不会删除。' }),
    el('div', { class: 'row' }, [
      button(
        '确认重置',
        () => {
          resetTutorialProgress();
          m.close();
          location.reload();
        },
        { class: 'btn btn-submit' },
      ),
      button('取消', () => m.close(), { class: 'btn' }),
    ]),
  ]);
  const m = modal('重置进度', body, { noClose: true });
}
