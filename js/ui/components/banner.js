import {element, button} from '../dom.js';
import {t} from '../../i18n/index.js';
export function banner({offline, message, onRetry, busy, onUpdate, pending}) {
 const root = element('aside', null, 'stack'); root.setAttribute('aria-live', 'polite');
 if (offline) { const box = element('div', null, 'banner toolbar'); box.append(element('span', t('offline')), button(t('retry'), onRetry, {disabled: busy})); root.append(box); }
 if (pending) {
  const box = element('div', null, 'banner stack');
  if (!pending.conflict) box.append(element('span', t(pending.saving ? 'savingBackground' : 'savePending')));
  if (!pending.saving) { const actions = element('div', null, 'toolbar');
   if (pending.error) box.append(element('span', pending.error));
   if (pending.conflict) actions.append(button(t('discardAndReload'), pending.reload, {disabled: busy || offline}));
   else actions.append(button(t('retrySave'), pending.retry, {disabled: busy || offline}), button(t('recoverDraft'), pending.edit, {disabled: busy || offline}), button(t('discardSave'), pending.discard, {disabled: busy}));
   box.append(actions);
  } root.append(box);
 }
 if (message) root.append(element('p', message, 'banner'));
 if (onUpdate) { const box = element('div', null, 'banner toolbar'); box.append(element('span', t('updateReady')), button(t('update'), onUpdate, {disabled: busy})); root.append(box); }
 return root;
}
