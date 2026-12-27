// 手册示例场景的只读 TypeScript 代码框:
// CodeMirror 提供语法高亮、行号、局部选中复制与横向滚动, 关键行通过 line decoration 高亮。
import { EditorState } from '@codemirror/state';
import { EditorView, Decoration, lineNumbers } from '@codemirror/view';
import { javascript } from '@codemirror/lang-javascript';
import { syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language';
import { tokyoNight } from '@uiw/codemirror-theme-tokyo-night';

export interface SceneCodeHandle {
  el: HTMLElement;
  destroy(): void;
}

export function mountSceneCode(code: string, highlightLines: number[]): SceneCodeHandle {
  const lineStarts = [0];
  for (let i = 0; i < code.length; i++) {
    if (code[i] === '\n') lineStarts.push(i + 1);
  }
  const ranges = highlightLines
    .filter((n) => n >= 1 && n <= lineStarts.length)
    .sort((a, b) => a - b)
    .map((n) => Decoration.line({ class: 'cm-scene-key-line' }).range(lineStarts[n - 1]));

  const state = EditorState.create({
    doc: code,
    extensions: [
      lineNumbers(),
      javascript({ typescript: true }),
      tokyoNight,
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      EditorState.readOnly.of(true),
      EditorView.contentAttributes.of({ 'aria-label': '示例代码', spellcheck: 'false' }),
      EditorView.decorations.of(Decoration.set(ranges, true)),
      EditorView.theme({
        '&': {
          backgroundColor: 'transparent',
          color: 'var(--text-primary)',
          fontSize: '12px',
        },
        '.cm-scroller': {
          fontFamily: "'Maple Mono', ui-monospace, Consolas, monospace",
          lineHeight: '1.65',
          overflow: 'auto',
        },
        '.cm-content': {
          padding: '8px 0',
          fontFamily: "'Maple Mono', ui-monospace, Consolas, monospace",
        },
        '.cm-gutters': {
          backgroundColor: 'transparent',
          color: 'var(--text-faint)',
          border: 'none',
        },
        '.cm-lineNumbers .cm-gutterElement': {
          padding: '0 8px 0 10px',
        },
      }),
    ],
  });

  const view = new EditorView({ state, parent: document.createElement('div') });
  const el = view.dom;
  el.classList.add('scene-code-editor');
  return {
    el,
    destroy: () => view.destroy(),
  };
}
