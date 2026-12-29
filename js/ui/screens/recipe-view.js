import {element, userText, button} from '../dom.js';
import {photoPlaceholder} from '../components/card.js';
import {t} from '../../i18n/index.js';
export function recipeView({data, online, onBack, onEdit, onDelete}) {
 const root = element('article', null, 'panel stack recipe-detail');
 root.append(button(t('back'), onBack), userText('h1', data.title), photoPlaceholder(data));
 for (const [name, tag] of [['ingredients', 'ul'], ['steps', 'ol']]) {
  const section = element('section'); section.append(element('h2', t(name)));
  const list = element(tag); for (const text of data[name]) list.append(userText('li', text)); section.append(list); root.append(section);
 }
 if (data.notes) {
  const notes = element('ul', null, 'recipe-notes');
  for (const line of data.notes.split(/\r?\n/).map(value => value.trim()).filter(Boolean)) notes.append(userText('li', line));
  const section = element('section'); section.append(element('h2', t('notes')), notes); root.append(section);
 }
 const actions = element('div', null, 'toolbar'); actions.append(button(t('edit'), onEdit, {disabled: !online}), button(t('delete'), onDelete, {disabled: !online})); root.append(actions);
 root.setOnline = value => { actions.querySelectorAll('button').forEach(node => { node.disabled = !value; }); };
 return root;
}
