// 共用头像组件: 图片头像或按用户名稳定着色的首字母头像。
import { el } from './ui';

/** Deterministic hue from a username, so the same user always gets the same avatar color. */
function hueOf(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return h;
}

export function avatarNode(
  name: string,
  avatar: string | null | undefined,
  className = 'user-avatar',
): HTMLElement {
  const fallback = (): HTMLElement =>
    el('span', {
      class: className,
      text: (name[0] ?? '?').toUpperCase(),
      style: `background: hsl(${hueOf(name)} 42% 38%)`,
    });
  if (avatar) {
    const img = el('img', {
      class: `${className} ${className}-img`,
      src: avatar,
      alt: name,
      referrerpolicy: 'no-referrer',
      onerror: () => img.replaceWith(fallback()),
    });
    return img;
  }
  return fallback();
}
