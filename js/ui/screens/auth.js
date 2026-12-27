import {t, errorText} from '../../i18n/index.js';
import {element, field, button} from '../dom.js';
export function authScreen({onSubmit, offline}) {
 const root = element('section', null, 'panel stack'); let registering = false;
 function draw() {
  root.replaceChildren(element('h1', t(registering ? 'register' : 'login')));
  const form = element('form', null, 'stack'); form.noValidate = true;
  const name = field(t('username')); name.input.autocomplete = 'username'; name.input.autocapitalize = 'none'; name.input.spellcheck = false;
  name.input.dir = 'ltr'; name.label.append(element('small', t('usernameHint'), 'help'));
  const password = field(t('password'), {type: 'password'}); password.input.autocomplete = registering ? 'new-password' : 'current-password';
  const confirmation = field(t('confirmation'), {type: 'password'}); confirmation.input.autocomplete = 'new-password';
  form.append(name.label, password.label);
  if (registering) form.append(confirmation.label, element('p', t('passwordHint'), 'help'), element('p', t('firstAdmin'), 'help'));
  const status = element('p', offline ? t('offline') : '', 'error'); status.setAttribute('role', 'alert');
  const submit = element('button', t(registering ? 'register' : 'login'), 'button button-primary'); submit.type = 'submit'; submit.disabled = offline;
  root.setOnline = value => { offline = !value; submit.disabled = offline; };
  const toggle = button(t(registering ? 'login' : 'register'), () => { registering = !registering; draw(); });
  form.append(status, submit); root.append(form, toggle);
  form.addEventListener('submit', async event => {
   event.preventDefault(); if (submit.disabled) return;
   const controls = [...form.querySelectorAll('input,button'), toggle]; controls.forEach(x => x.disabled = true); status.textContent = t('working');
   try { await onSubmit(registering, name.input.value, password.input.value, confirmation.input.value); }
   catch (error) { status.textContent = errorText(error); }
   finally { controls.forEach(x => x.disabled = false); submit.disabled = offline; }
  });
 }
 draw(); return root;
}
