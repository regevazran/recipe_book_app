import {t, errorText} from '../../i18n/index.js';
import {element, field} from '../dom.js';
export function accessScreen({connected, onActivate, onForget, onProbe, initialError = ''}) {
 const root = element('section', null, 'panel stack');
 root.append(element('h1', t('title')), element('h2', t('stage')), element('p', t('intro'), 'help'));
 const status = element('p', initialError, 'error'); status.setAttribute('role', 'status');
 const controls = [];
 async function run(action, success) {
  controls.forEach(c => c.disabled = true); status.textContent = t('working');
  try { await action(); status.textContent = t(success); }
  catch (error) { status.textContent = errorText(error); }
  finally { controls.forEach(c => c.disabled = false); }
 }
 function button(key, action, success) {
  const b = element('button', t(key), 'button button-primary'); b.type = 'button';
  b.addEventListener('click', () => run(action, success)); controls.push(b); root.append(b);
 }
 if (!connected) {
  root.append(element('p', t('help')));
  const form = element('form', null, 'stack');
  const {label, input} = field(t('code'), {type: 'password'});
  input.autocomplete = 'off'; input.spellcheck = false; input.required = true;
  const submit = element('button', t('activate'), 'button button-primary'); submit.type = 'submit';
  controls.push(input, submit); form.append(label, submit);
  form.addEventListener('submit', event => { event.preventDefault(); const code = input.value.trim(); input.value = ''; void run(() => onActivate(code), 'connected'); });
  root.append(form);
 } else { root.append(element('p', t('connected'))); button('probe', onProbe, 'passed'); }
 button('forget', async () => { if (confirm(t('confirmForget'))) await onForget(); }, 'stage');
 root.append(status); return root;
}
