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
import { pageHref } from './manual-catalog';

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
  const container = el('div', { class: 'manual-facts' });
  const groups = new Map<string, DocFact[]>();
  for (const fact of facts) {
    const key = fact.group ?? 'default';
    const list = groups.get(key) ?? [];
    list.push(fact);
    groups.set(key, list);
  }
  for (const groupFacts of groups.values()) {
    const metricsGroup = groupFacts.length > 0 && groupFacts.every((f) => f.metrics?.length);
    const row = el('div', {
      class: 'manual-fact-row' + (metricsGroup ? ' manual-fact-row--metrics' : ''),
    });
    for (const fact of groupFacts) {
      if (fact.metrics?.length) {
        const metricRow = el('div', { class: 'manual-fact manual-fact-metrics' }, [
          el('div', { class: 'manual-harvest-name', text: fact.label }),
          el(
            'div',
            { class: 'manual-harvest-metrics' },
            fact.metrics.map((metric) =>
              el(
                'span',
                {
                  class: `manual-harvest-metric tone-${metric.tone ?? 'neutral'}`,
                  title: `${metric.label}: ${metric.value}`,
                },
                [
                  ...(metric.icon
                    ? [el('span', { class: 'manual-harvest-icon' }, [icon(metric.icon, 12)])]
                    : []),
                  el('span', { class: 'manual-harvest-label', text: metric.label }),
                  el('span', { class: 'manual-harvest-value', text: metric.value }),
                ],
              ),
            ),
          ),
        ]);
        row.append(metricRow);
        continue;
      }

      const card = el(
        'div',
        {
          class: `manual-fact tone-${fact.tone ?? 'neutral'}${fact.wide ? ' manual-fact-wide' : ''}`,
        },
        [],
      );
      const headChildren: Node[] = [];
      if (fact.icon) {
        headChildren.push(el('span', { class: 'manual-fact-icon' }, [icon(fact.icon, 14)]));
      }
      headChildren.push(el('span', { class: 'manual-fact-label', text: fact.label }));
      card.append(el('div', { class: 'manual-fact-head' }, headChildren));

      if (fact.chips) {
        const chips = el(
          'div',
          { class: 'manual-fact-chips' },
          fact.chips.map((chip) => {
            const cls = `manual-fact-chip tone-${chip.tone ?? 'neutral'}`;
            const children = [chipIcon(chip), el('span', { text: chip.label })];
            if (chip.code && chip.kind) {
              const docId = `${chip.kind}-${chip.code}`;
              return el(
                'a',
                { class: cls, href: pageHref(docId), title: `查看${chip.label}文档` },
                children,
              );
            }
            return el('span', { class: cls, title: chip.label }, children);
          }),
        );
        if (fact.chips.length === 0) {
          chips.append(el('span', { class: 'manual-fact-empty', text: '无' }));
        }
        card.append(chips);
      } else if (fact.value) {
        card.append(el('div', { class: 'manual-fact-value', text: fact.value }));
      }
      if (fact.note) card.append(el('div', { class: 'manual-fact-note', text: fact.note }));
      row.append(card);
    }
    container.append(row);
  }
  return container;
}
