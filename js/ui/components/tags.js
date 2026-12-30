import {element, button, field} from '../dom.js';
import {t, errorText} from '../../i18n/index.js';
import {confirmDialog} from './dialog.js';
export function tagPicker(tags, selected, onChange) {
 const root = element('fieldset', null, 'tag-picker'); root.append(element('legend', t('tags')));
 const inputs = [];
 for (const tag of tags) {
  const label = element('label', null, 'tag-choice'), input = element('input'); input.type = 'checkbox'; input.value = tag.id; input.checked = selected.includes(tag.id);
  input.addEventListener('change', () => onChange(root.values())); label.append(input, element('span', tag.name)); root.append(label); inputs.push(input);
 }
 root.values = () => inputs.filter(input => input.checked).map(input => input.value); return root;
}
export function favoriteButton(data, action, online) {
 const node = button(data.favorite ? '★' : '☆', action, {disabled: !online}); node.classList.add('favorite-button');
 node.setAttribute('aria-label', t(data.favorite ? 'favoriteRemove' : 'favoriteAdd') + ': ' + data.title);
 node.setAttribute('aria-pressed', String(Boolean(data.favorite))); return node;
}
export function editTagsDialog(tags, onSave) {
 return new Promise(resolve => {
  const dialog = element('dialog', null, 'dialog tag-dialog stack'), title = element('h2', t('editTags')); title.id = 'tags-title'; dialog.setAttribute('aria-labelledby', title.id);
  const list = element('div', null, 'stack'), status = element('p', '', 'error'); status.setAttribute('role', 'alert');
  const rows = []; let busy = false;
  function addRow(tag) {
   const row = element('div', null, 'tag-edit-row'), name = field(t('tagName'), {value: tag.name}); name.input.maxLength = 80;
   const item = {id: tag.id, row, name}; rows.push(item);
   row.append(name.label, button(t('delete'), async () => {
    if (await confirmDialog(t('confirmTagDelete'))) { rows.splice(rows.indexOf(item), 1); row.remove(); add.focus(); }
   })); list.append(row); return name.input;
  }
  const add = button(t('addTag'), () => addRow({id: crypto.randomUUID(), name: ''}).focus());
  tags.forEach(addRow);
  const cancel = button(t('cancel'), () => dialog.close());
  const save = button(t('save'), async () => {
   if (busy) return; busy = true; controls(); status.textContent = t('working');
   try { await onSave(rows.map(item => ({id: item.id, name: item.name.input.value}))); dialog.close(); }
   catch (error) { status.textContent = errorText(error); }
   finally { busy = false; controls(); }
  }, {primary: true});
  function controls() { dialog.querySelectorAll('button,input').forEach(node => { node.disabled = busy; }); }
  const actions = element('div', null, 'toolbar'); actions.append(cancel, save);
  dialog.append(title, list, add, status, actions); document.body.append(dialog);
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', () => { dialog.remove(); resolve(); }, {once: true}); dialog.showModal();
 });
}
