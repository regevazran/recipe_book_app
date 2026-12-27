import {element, userText, button} from '../dom.js';
import {t, errorText} from '../../i18n/index.js';
export function adminScreen({users, max, admin, onDelete, onBack}) {
 const root = element('section', null, 'panel stack');
 root.append(button(t('back'), onBack), element('h1', t('adminMenu')), element('p', t('usersCount', {count: Object.keys(users).length, max})));
 const status = element('p', '', 'error'); status.setAttribute('role', 'alert'); root.append(status);
 for (const [username, profile] of Object.entries(users)) {
  const row = element('div', null, 'toolbar'); row.append(userText('span', username));
  if (username === admin) row.append(element('span', t('currentAdmin'), 'help'));
  else row.append(button(t('delete'), async () => {
   root.querySelectorAll('button').forEach(b => b.disabled = true);
   try { await onDelete({username, accountId: profile.accountId}); }
   catch (error) { status.textContent = errorText(error); }
   finally { root.querySelectorAll('button').forEach(b => b.disabled = false); }
  }));
  root.append(row);
 }
 return root;
}
