import {t, errorText} from '../../i18n/index.js';
import {element, field} from '../dom.js';
export function accessScreen({onActivate}) {
 const root = element('section', null, 'panel stack');
 root.append(element('h1', t('accessTitle')), element('p', t('help')));
 const form = element('form', null, 'stack'); form.noValidate = true;
 const {label, input} = field(t('code'), {type: 'password'});
 input.autocomplete = 'off'; input.spellcheck = false;
 const submit = element('button', t('activate'), 'button button-primary'); submit.type = 'submit';
 const status = element('p', '', 'error'); status.setAttribute('role', 'alert');
 form.append(label, submit, status); root.append(form);
 form.addEventListener('submit', async event => {
  event.preventDefault(); if (submit.disabled) return;
  const code = input.value.trim(); input.value = ''; input.disabled = submit.disabled = true; status.textContent = t('working');
  try { await onActivate(code); } catch (error) { status.textContent = errorText(error); }
  finally { input.disabled = submit.disabled = false; }
 });
 return root;
}
