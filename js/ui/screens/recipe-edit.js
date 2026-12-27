import {element, field, button} from '../dom.js';
import {t, errorText} from '../../i18n/index.js';
export function recipeEdit({draft, isNew, online, imageURL, onSave, onCancel, onReload, onPhoto, onDirty, onBusy}) {
 const root = element('section', null, 'panel stack'); root.append(element('h1', t(isNew ? 'addRecipe' : 'edit')));
 const form = element('form', null, 'stack'); form.noValidate = true;
 const title = field(t('recipeTitle'), {value: draft.title});
 const ingredients = field(t('ingredients'), {value: draft.ingredients.join('\n'), multiline: true}); ingredients.label.append(element('small', t('ingredientsHint'), 'help'));
 const steps = field(t('steps'), {value: draft.steps.join('\n'), multiline: true}); steps.label.append(element('small', t('stepsHint'), 'help'));
 const notes = field(t('notes'), {value: draft.notes, multiline: true});
 const photo = field(t('photo'), {type: 'file'}); photo.input.accept = 'image/*';
 const preview = element('div', null, 'photo-preview'); let previewURL = imageURL, ownedURL = null, busy = false;
 function showPreview() { preview.replaceChildren(); if (previewURL) { const image = element('img', null, 'recipe-image'); image.src = previewURL; image.alt = t('photo'); preview.append(image); } }
 showPreview();
 const remove = button(t('removePhoto'), () => { draft.photo = null; previewURL = null; photo.input.value = ''; onDirty(); showPreview(); });
 const status = element('p', '', 'error'); status.setAttribute('role', 'alert');
 const submit = element('button', t('save'), 'button button-primary'); submit.type = 'submit';
 const cancel = button(t('cancel'), onCancel);
 const reload = button(t('reload'), onReload); reload.hidden = true;
 const actions = element('div', null, 'toolbar'); actions.append(submit, cancel, reload);
 form.append(title.label, photo.label, preview, remove, ingredients.label, steps.label, notes.label, status, actions); root.append(form);
 function controls() {
  form.querySelectorAll('input,textarea,button').forEach(node => node.disabled = busy);
  form.querySelectorAll('input,textarea').forEach(node => node.disabled = busy || !online);
  submit.disabled = busy || !online; photo.input.disabled = busy || !online; remove.disabled = busy || !online;
 }
 function setBusy(value) { busy = value; controls(); onBusy(value); }
 for (const input of [title.input, ingredients.input, steps.input, notes.input]) input.addEventListener('input', onDirty);
 photo.input.addEventListener('change', async () => {
  const file = photo.input.files[0]; if (!file) return;
  setBusy(true); status.textContent = t('working');
  try {
   const prepared = await onPhoto(file); draft.photo = prepared;
   if (ownedURL) URL.revokeObjectURL(ownedURL);
   ownedURL = URL.createObjectURL(prepared.blob); previewURL = ownedURL; showPreview(); onDirty(); status.textContent = '';
  } catch (error) { status.textContent = errorText(error); }
  finally { photo.input.value = ''; setBusy(false); }
 });
 form.addEventListener('submit', async event => {
  event.preventDefault(); if (busy || !online) return;
  const lines = value => value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  Object.assign(draft, {title: title.input.value, ingredients: lines(ingredients.input.value), steps: lines(steps.input.value), notes: notes.input.value});
  if (!draft.title.trim()) { status.textContent = t('titleRequired'); title.input.focus(); return; }
  setBusy(true); status.textContent = t('working');
  try { await onSave(draft); }
  catch (error) { status.textContent = errorText(error); reload.hidden = error.message !== 'conflict'; }
  finally { setBusy(false); }
 });
 root.setOnline = value => { online = value; controls(); };
 root.dispose = () => { if (ownedURL) URL.revokeObjectURL(ownedURL); };
 controls(); return root;
}
