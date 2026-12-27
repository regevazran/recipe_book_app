import {element, button, userText} from '../dom.js';
import {t} from '../../i18n/index.js';
export function header({session, admin, busy, onHome, onAdmin, onLogout, onForget}) {
 const root = element('header', null, 'header');
 root.append(button(t('title'), onHome, {disabled: busy}));
 if (session) root.append(userText('span', t('welcome', {username: session.username})));
 const menu = element('details', null, 'menu'); menu.append(element('summary', t('menu')));
 const items = element('div', null, 'stack menu-items');
 if (session?.username === admin) items.append(button(t('adminMenu'), onAdmin, {disabled: busy}));
 if (session) items.append(button(t('logout'), onLogout, {disabled: busy}));
 items.append(button(t('forget'), onForget, {disabled: busy})); menu.append(items); root.append(menu); return root;
}
