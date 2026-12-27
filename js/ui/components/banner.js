import {element, button} from '../dom.js';
import {t} from '../../i18n/index.js';
export function banner({offline, message, onRetry, busy, onUpdate}) {
 const root = element('aside', null, 'stack'); root.setAttribute('aria-live', 'polite');
 if (offline) { const box = element('div', null, 'banner toolbar'); box.append(element('span', t('offline')), button(t('retry'), onRetry, {disabled: busy})); root.append(box); }
 if (message) root.append(element('p', message, 'banner'));
 if (onUpdate) { const box = element('div', null, 'banner toolbar'); box.append(element('span', t('updateReady')), button(t('update'), onUpdate, {disabled: busy})); root.append(box); }
 return root;
}
