// Reusable login user card: avatar + name (+ dev badge), click-to-login when signed out.
// GitHub 登录时展示 GitHub 头像; 无头像 (开发模式/加载失败) 回退为首字母色块。
import { el } from './ui';
import { fetchUser } from '../core/net';
import { openLoginModal } from './login-modal';
import { avatarNode } from './avatar';

/** Build a signed-in avatar card (GitHub avatar or initial tile + name + optional dev badge). */
function signedIn(name: string, dev: boolean, avatar: string | null | undefined): HTMLElement {
  const avatarEl = avatarNode(name, avatar);
  const info = el('span', { class: 'user-card-meta' }, [
    el('span', { class: 'user-name', text: name }),
  ]);
  if (dev) info.append(el('span', { class: 'user-dev', text: '本地' }));
  const card = el(
    'span',
    {
      class: 'user-card user-on',
      title: '查看个人信息',
      role: 'button',
      tabindex: '0',
    },
    [avatarEl, info],
  );
  const openProfile = (): void => {
    location.hash = '#/profile';
  };
  card.addEventListener('click', openProfile);
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openProfile();
    }
  });
  return card;
}

/** Build a signed-out card that opens the login provider chooser. */
function signedOut(): HTMLElement {
  const avatar = el('span', { class: 'user-avatar user-avatar-off', text: '?' });
  const label = el('span', { class: 'user-card-meta' }, [
    el('span', { class: 'user-name', text: '未登录' }),
  ]);
  const card = el('span', { class: 'user-card', title: '点击登录' }, [avatar, label]);
  card.addEventListener('click', () => openLoginModal());
  return card;
}

/** Create a user card that fills itself in once /auth/me resolves. */
export function userCard(): HTMLElement {
  const host = el('span', { class: 'user-card-pending' }, [
    el('span', { class: 'user-avatar user-avatar-off', text: '…' }),
  ]);
  void fetchUser().then((user) => {
    const card = user ? signedIn(user.name, user.dev, user.avatar) : signedOut();
    host.replaceWith(card);
  });
  return host;
}
