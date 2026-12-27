// 作物/地块图鉴属性卡片: 图标 + 语义色 + 胶囊列表。
import {
  TILES,
  type CropType,
  type DocFact,
  type DocFactChip,
  type TileType,
} from '@robofarm/shared';
import { loadSprites } from '../core/sprites';
import { icon } from '../ui/icon';
import { el } from '../ui/ui';

function chipIcon(chip: DocFactChip): HTMLElement {
  const host = el('span', { class: 'manual-fact-chip-icon' });
  if (chip.kind === 'crop' && chip.code) {
    const fallback = icon('sprout', 12);
    host.append(fallback);
    void loadSprites().then((sprites) => {
      const stages = sprites.crops[chip.code as CropType];
      const stage = stages?.[stages.length - 1];
      if (stage) host.replaceChildren(el('img', { src: stage.src, alt: '' }));
    });
    return host;
  }
  if (chip.kind === 'tile' && chip.code) {
    const cfg = TILES[chip.code as TileType];
    const fallback = icon('layers', 12);
    host.append(fallback);
    if (cfg) {
      void loadSprites().then((sprites) => {
        const tile = sprites.tiles[cfg.sprite];
        if (tile) host.replaceChildren(el('img', { src: tile.src, alt: '' }));
      });
    }
    return host;
  }
  host.append(icon('sprout', 12));
  return host;
}

export function renderDocFacts(facts: DocFact[]): HTMLElement {
  const grid = el('div', { class: 'manual-facts' });
  for (const fact of facts) {
    const card = el(
      'div',
      {
        class: `manual-fact tone-${fact.tone ?? 'neutral'}${fact.wide ? ' manual-fact-wide' : ''}`,
      },
      [],
    );
    const headChildren: Node[] = [];
    if (fact.icon)
      headChildren.push(el('span', { class: 'manual-fact-icon' }, [icon(fact.icon, 14)]));
    headChildren.push(el('span', { class: 'manual-fact-label', text: fact.label }));
    card.append(el('div', { class: 'manual-fact-head' }, headChildren));

    if (fact.chips) {
      const chips = el(
        'div',
        { class: 'manual-fact-chips' },
        fact.chips.map((chip) =>
          el(
            'span',
            { class: `manual-fact-chip tone-${chip.tone ?? 'neutral'}`, title: chip.label },
            [chipIcon(chip), el('span', { text: chip.label })],
          ),
        ),
      );
      if (fact.chips.length === 0) {
        chips.append(el('span', { class: 'manual-fact-empty', text: '无' }));
      }
      card.append(chips);
    } else if (fact.value) {
      card.append(el('div', { class: 'manual-fact-value', text: fact.value }));
    }
    if (fact.note) card.append(el('div', { class: 'manual-fact-note', text: fact.note }));
    grid.append(card);
  }
  return grid;
}
