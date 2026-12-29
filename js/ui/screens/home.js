import {element, button} from '../dom.js';
import {card, photoPlaceholder} from '../components/card.js';
import {t} from '../../i18n/index.js';
export function homeScreen({records, online, onAdd, onOpen}) {
 const root = element('section', null, 'stack'); const toolbar = element('div', null, 'toolbar');
 const add = button(t('addRecipe'), onAdd, {primary: true, disabled: !online});
 toolbar.append(element('h1', t('home')), add); root.append(toolbar);
 const empty = element('p', t(online ? 'empty' : 'emptyOffline'), 'panel'); root.append(empty);
 const grid = element('div', null, 'recipe-grid');
 const cards = new Map();
 root.updateRecords = next => {
  const sorted = [...next].sort((a, b) => String(b.data.updatedAt).localeCompare(String(a.data.updatedAt)));
  const ids = new Set(sorted.map(row => row.data.id));
  const anchor = [...grid.children].find(node => ids.has(node.dataset.recipe) && node.getBoundingClientRect().bottom > 0);
  const top = anchor?.getBoundingClientRect().top, x = window.scrollX, y = window.scrollY, focused = document.activeElement;
  let changed = false;
  for (const [id, item] of cards) if (!ids.has(id)) {
   item.node.querySelectorAll('img').forEach(img => URL.revokeObjectURL(img.src));
   item.node.remove(); cards.delete(id); changed = true;
  }
  sorted.forEach((row, index) => {
   const data = row.data; let item = cards.get(data.id);
   if (!item) {
    const node = card(data, () => onOpen(data.id)); node.dataset.recipe = data.id;
    item = {node, data}; cards.set(data.id, item); changed = true;
   } else {
    if (item.data.title !== data.title) { item.node.querySelector('h2').textContent = data.title; changed = true; }
    if (item.data.imageVersion !== data.imageVersion || item.data.imageExt !== data.imageExt) {
     item.node.querySelectorAll('img').forEach(img => URL.revokeObjectURL(img.src));
     item.node.querySelector('.photo-placeholder').replaceWith(photoPlaceholder(data)); changed = true;
    }
    item.data = data;
   }
   if (grid.children[index] !== item.node) { grid.insertBefore(item.node, grid.children[index] ?? null); changed = true; }
  });
  if (empty.hidden !== (next.length > 0)) empty.hidden = next.length > 0;
  if (changed && root.isConnected) {
   if (focused?.isConnected && document.activeElement !== focused) focused.focus({preventScroll: true});
   window.scrollTo(x, anchor?.isConnected ? y + anchor.getBoundingClientRect().top - top : y);
  }
  return changed;
 };
 root.setOnline = value => { add.disabled = !value; empty.textContent = t(value ? 'empty' : 'emptyOffline'); };
 root.append(grid); root.updateRecords(records); return root;
}
