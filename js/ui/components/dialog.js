import {element, button} from '../dom.js';
import {t} from '../../i18n/index.js';
export function confirmDialog(message) {
 return new Promise(resolve => {
  const dialog = element('dialog', null, 'dialog'); const title = element('h2', message); title.id = 'confirm-title';
  dialog.setAttribute('aria-labelledby', title.id);
  const actions = element('div', null, 'toolbar');
  const cancel = button(t('cancel'), () => dialog.close('cancel'));
  actions.append(cancel, button(t('confirm'), () => dialog.close('confirm'), {primary: true}));
  dialog.append(title, actions); document.body.append(dialog);
  dialog.addEventListener('close', () => { const result = dialog.returnValue === 'confirm'; dialog.remove(); resolve(result); }, {once: true});
  dialog.showModal(); cancel.focus();
 });
}
