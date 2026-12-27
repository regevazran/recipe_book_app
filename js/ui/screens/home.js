import {element, button} from '../dom.js';
import {card} from '../components/card.js';
import {t} from '../../i18n/index.js';
export function homeScreen({records, online, onAdd, onOpen}) {
 const root = element('section', null, 'stack'); const toolbar = element('div', null, 'toolbar');
 toolbar.append(element('h1', t('home')), button(t('addRecipe'), onAdd, {primary: true, disabled: !online})); root.append(toolbar);
 if (!records.length) root.append(element('p', t(online ? 'empty' : 'emptyOffline'), 'panel'));
 const grid = element('div', null, 'recipe-grid');
 for (const row of [...records].sort((a, b) => String(b.data.updatedAt).localeCompare(String(a.data.updatedAt)))) grid.append(card(row.data, () => onOpen(row.data.id)));
 root.append(grid); return root;
}
