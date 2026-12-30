import {tagPicker, favoriteButton} from '../components/tags.js';
import {element, button, field} from '../dom.js';
import {card, photoPlaceholder} from '../components/card.js';
import {t} from '../../i18n/index.js';
export function homeScreen({tags = [], filters = {favorite: false, tags: []}, onFilters = () => {}, onFavorite, onEditTags, records, online, onAdd, onOpen, query = '', onSearch = () => {}}) {
 const root = element('section', null, 'stack'); const toolbar = element('div', null, 'toolbar');
 const add = button(t('addRecipe'), onAdd, {primary: true, disabled: !online});
 toolbar.append(element('h1', t('home')), add); root.append(toolbar);
 const search = field(t('searchTitle'), {type: 'search', value: query}); search.input.autocomplete = 'off';
 search.input.setAttribute('aria-controls', 'recipe-results');
 const clear = button(t('clearSearch'), () => { search.input.value = ''; filterInput(); search.input.focus(); });
 const searchBar = element('div', null, 'recipe-search'); searchBar.append(search.label, clear); root.append(searchBar);
 const favoriteFilter = button(t('favoritesOnly'), () => { filters.favorite = !filters.favorite; updateFilters(); });
 const manage = button(t('editTags'), onEditTags, {disabled: !online});
 const filtersBar = element('div', null, 'toolbar'); filtersBar.append(favoriteFilter, manage); root.append(filtersBar);
 let picker = tagPicker(tags, filters.tags, value => { filters.tags = value; updateFilters(); }); root.append(picker);
 function updateFilters() { favoriteFilter.setAttribute('aria-pressed', String(filters.favorite)); onFilters(filters); applyFilter(); }
 favoriteFilter.setAttribute('aria-pressed', String(filters.favorite));
 root.setTags = next => {
  if (JSON.stringify(tags) === JSON.stringify(next)) return;
  tags = next; filters.tags = filters.tags.filter(id => tags.some(tag => tag.id === id));
  const replacement = tagPicker(tags, filters.tags, value => { filters.tags = value; updateFilters(); }); picker.replaceWith(replacement); picker = replacement; updateFilters();
 };
 const empty = element('p', null, 'panel'); empty.setAttribute('role', 'status'); root.append(empty);
 const grid = element('div', null, 'recipe-grid'); grid.id = 'recipe-results';
 const cards = new Map();
 const normalize = value => value.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ');
 function applyFilter() {
  const term = normalize(search.input.value); let count = 0, changed = false;
  for (const {node, data} of cards.values()) {
   const matches = normalize(data.title).includes(term) && (!filters.favorite || Boolean(data.favorite)) && (!filters.tags.length || filters.tags.some(id => data.tagIds?.includes(id)));
   if (node.hidden === matches) { node.hidden = !matches; changed = true; }
   if (matches) count++;
  }
  if (empty.hidden !== (count > 0)) empty.hidden = count > 0;
  const message = t(cards.size && (filters.favorite || filters.tags.length) ? 'noFilterResults' : term && cards.size ? 'noSearchResults' : online ? 'empty' : 'emptyOffline');
  if (empty.textContent !== message) empty.textContent = message;
  const disabled = search.input.value.length === 0; if (clear.disabled !== disabled) clear.disabled = disabled;
  return changed;
 }
 function filterInput() { onSearch(search.input.value); applyFilter(); }
 search.input.addEventListener('input', filterInput);
 root.updateRecords = next => {
  const sorted = [...next].sort((a, b) => String(b.data.updatedAt).localeCompare(String(a.data.updatedAt)));
  const ids = new Set(sorted.map(row => row.data.id));
  const anchor = [...grid.children].find(node => !node.hidden && ids.has(node.dataset.recipe) && node.getBoundingClientRect().bottom > 0);
  const top = anchor?.getBoundingClientRect().top, x = window.scrollX, y = window.scrollY, focused = document.activeElement;
  let changed = false;
  for (const [id, item] of cards) if (!ids.has(id)) {
   item.node.querySelectorAll('img').forEach(img => URL.revokeObjectURL(img.src));
   item.node.remove(); cards.delete(id); changed = true;
  }
  sorted.forEach((row, index) => {
   const data = row.data; let item = cards.get(data.id);
   if (!item) {
    const node = card(data, () => onOpen(data.id), () => onFavorite(data.id), online); node.dataset.recipe = data.id;
    item = {node, data}; cards.set(data.id, item); changed = true;
   } else {
    if (item.data.title !== data.title) { item.node.querySelector('h2').textContent = data.title; changed = true; }
    if (item.data.imageVersion !== data.imageVersion || item.data.imageExt !== data.imageExt) {
     item.node.querySelectorAll('img').forEach(img => URL.revokeObjectURL(img.src));
     item.node.querySelector('.photo-placeholder').replaceWith(photoPlaceholder(data)); changed = true;
    }
    if (item.data.favorite !== data.favorite || item.data.title !== data.title) { item.node.querySelector('.favorite-button').replaceWith(favoriteButton(data, () => onFavorite(data.id), online)); changed = true; }
    item.data = data;
   }
   if (grid.children[index] !== item.node) { grid.insertBefore(item.node, grid.children[index] ?? null); changed = true; }
  });
  changed = applyFilter() || changed;
  if (changed && root.isConnected) {
   if (focused?.isConnected && document.activeElement !== focused) focused.focus({preventScroll: true});
   window.scrollTo(x, anchor?.isConnected && !anchor.hidden ? y + anchor.getBoundingClientRect().top - top : y);
  }
  return changed;
 };
 root.setOnline = value => { online = value; add.disabled = manage.disabled = !value; grid.querySelectorAll('.favorite-button').forEach(node => { node.disabled = !value; }); applyFilter(); };
 root.append(grid); root.updateRecords(records); return root;
}
