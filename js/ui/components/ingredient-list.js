import {element, button} from '../dom.js';
import {t} from '../../i18n/index.js';

export function ingredientList(values, onDirty) {
 const root = element('div', null, 'field');
 const label = element('span', t('ingredients')); label.id = 'ingredients-label';
 const list = element('div', null, 'ingredient-list'); list.setAttribute('role', 'group'); list.setAttribute('aria-labelledby', label.id);
 const hint = element('small', t('ingredientListHint'), 'help'); hint.id = 'ingredients-hint';
 root.append(label, list, hint);
 let rows = [], disabled = false, dragging = null;
 const filled = row => Boolean(row.input.value.trim());
 function focus(row) { row?.input.focus(); }
 function remove(row) {
  if (disabled) return;
  const index = rows.indexOf(row); rows.splice(index, 1); row.node.remove();
  refresh(); focus(rows[Math.min(index, rows.length - 1)]); onDirty();
 }
 function move(row, offset) {
  const index = rows.indexOf(row), next = index + offset;
  if (disabled || !filled(row) || next < 0 || next >= rows.length || !filled(rows[next])) return;
  [rows[index], rows[next]] = [rows[next], rows[index]]; refresh(); focus(row); onDirty();
 }
 function create(value = '') {
  const node = element('div', null, 'ingredient-row');
  const input = element('input', null, 'ingredient-input'); input.type = 'text'; input.value = value; input.dir = 'auto'; input.autocomplete = 'off';
  input.setAttribute('aria-describedby', hint.id);
  const marker = element('span', '•', 'ingredient-marker'); marker.setAttribute('aria-hidden', 'true');
  const handle = button('⠿', () => {}, {}); handle.className = 'ingredient-action ingredient-drag'; handle.tabIndex = -1;
  handle.setAttribute('aria-label', t('moveIngredient')); handle.title = t('moveIngredient');
  const trash = button('', () => remove(row)); trash.className = 'ingredient-action ingredient-delete'; trash.tabIndex = -1;
  trash.setAttribute('aria-label', t('deleteIngredient')); trash.title = t('deleteIngredient');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path'); path.setAttribute('d', 'M9 3h6l1 2h4v2H4V5h4l1-2Zm-3 6h12l-1 12H7L6 9Zm4 2v7h1v-7h-1Zm3 0v7h1v-7h-1Z'); svg.append(path); trash.append(svg);
  node.append(handle, marker, input, trash);
  const row = {node, input, handle, trash, marker};
  input.addEventListener('input', () => { refresh(); onDirty(); });
  input.addEventListener('keydown', event => {
   if (event.isComposing || disabled) return;
   if (event.altKey && ['ArrowUp', 'ArrowDown', 'Delete'].includes(event.key)) {
    event.preventDefault(); if (event.key === 'Delete') remove(row); else move(row, event.key === 'ArrowUp' ? -1 : 1); return;
   }
   if (event.key !== 'Enter') return;
   event.preventDefault();
   if (!filled(row)) { focus(rows[rows.indexOf(row) + 1] ?? row); return; }
   const start = input.selectionStart, end = input.selectionEnd;
   const remainder = input.value.slice(end); input.value = input.value.slice(0, start);
   const next = create(remainder); rows.splice(rows.indexOf(row) + 1, 0, next); refresh(); focus(next); next.input.setSelectionRange(0, 0); onDirty();
  });
  input.addEventListener('paste', event => {
   const text = event.clipboardData?.getData('text/plain'); if (!text || !/[\r\n]/.test(text) || disabled) return;
   event.preventDefault();
   const combined = input.value.slice(0, input.selectionStart) + text + input.value.slice(input.selectionEnd);
   const lines = combined.split(/\r\n?|\n/).map(x => x.trim()).filter(Boolean);
   input.value = lines.shift() ?? ''; const additions = lines.map(create);
   rows.splice(rows.indexOf(row) + 1, 0, ...additions); refresh(); focus(additions.at(-1) ?? row); onDirty();
  });
  input.addEventListener('blur', () => {
   // Keep the insertion row while it has focus; prune unused rows after focus moves.
   queueMicrotask(() => { if (!filled(row) && row !== rows.at(-1) && document.activeElement !== input && !dragging) { rows = rows.filter(item => item !== row); node.remove(); refresh(); } });
  });
  handle.addEventListener('pointerdown', event => {
   if (disabled || !filled(row) || event.button !== 0) return;
   event.preventDefault(); dragging = {row, order: rows.slice(), pointer: event.pointerId}; node.classList.add('is-dragging'); list.setPointerCapture(event.pointerId);
  });
  return row;
 }
 function refresh() {
  if (!rows.length || filled(rows.at(-1))) rows.push(create());
  // Only one trailing blank entry; the remaining minimum height is visual padding.
  while (rows.length > 1 && !filled(rows.at(-1)) && !filled(rows.at(-2)) && document.activeElement !== rows.at(-2).input) {
   const removed = rows.pop(); removed.node.remove();
  }
  const firstEmpty = rows.find(row => !filled(row));
  rows.forEach((row, index) => {
   row.node.classList.toggle('is-empty', !filled(row)); row.marker.hidden = !filled(row) && row !== firstEmpty;
   row.input.setAttribute('aria-label', t('ingredientNumber', {number: index + 1}));
   row.input.disabled = disabled; row.handle.disabled = row.trash.disabled = disabled || !filled(row);
   // Avoid moving connected rows on every keystroke: preserve selection and IME.
   if (list.children[index] !== row.node) list.insertBefore(row.node, list.children[index] ?? null);
  });
  list.querySelectorAll('.ingredient-spacer').forEach(node => node.remove());
  for (let index = rows.length; index < 3; index++) list.append(element('div', null, 'ingredient-spacer'));
 }
 list.addEventListener('pointermove', event => {
  if (!dragging) return;
  const row = dragging.row;
  const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('.ingredient-row');
  const other = rows.find(item => item.node === target);
  if (!other || other === row) return;
  const rect = other.node.getBoundingClientRect();
  rows.splice(rows.indexOf(row), 1);
  const index = rows.indexOf(other) + (event.clientY > rect.top + rect.height / 2 && filled(other) ? 1 : 0);
  rows.splice(index, 0, row); refresh();
 });
 function finish(cancel = false) {
  if (!dragging) return;
  const {row, order} = dragging; dragging = null; row.node.classList.remove('is-dragging');
  if (cancel) rows = order;
  else if (rows.some((item, index) => item !== order[index])) onDirty();
  refresh();
 }
 list.addEventListener('pointerup', () => finish()); list.addEventListener('pointercancel', () => finish(true));
 list.addEventListener('lostpointercapture', () => finish());
 rows = values.map(create); refresh();
 root.values = () => rows.map(row => row.input.value.trim()).filter(Boolean);
 root.setDisabled = value => { disabled = value; refresh(); };
 return root;
}
