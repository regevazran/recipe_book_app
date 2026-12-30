import {safeSourceURL} from '../../data/recipes.js';
import {tagPicker} from '../components/tags.js';
import {ingredientList} from '../components/ingredient-list.js';
import {growingText} from '../components/growing-text.js';
import {element, field, button} from '../dom.js';
import {t, errorText} from '../../i18n/index.js';
export function recipeEdit({tags = [], draft, isNew, online, imageURL, onSave, onCancel, onReload, onPhoto, onDirty, onBusy, initialError}) {
 const root = element('section', null, 'panel stack'); root.append(element('h1', t(isNew ? 'addRecipe' : 'edit')));
 const form = element('form', null, 'stack'); form.noValidate = true;
 const title = field(t('recipeTitle'), {value: draft.title});
 const ingredients = ingredientList(draft.ingredients, onDirty);
 const steps = growingText('steps', draft.steps.join('\n'), onDirty, {numbered: true});
 const notes = growingText('notes', draft.notes, onDirty);
 const source = field(t('source'), {value: draft.source ?? ''});
 const sourceUrl = field(t('sourceUrl'), {type: 'url', value: draft.sourceUrl ?? ''}); sourceUrl.input.dir = 'ltr';
 const prepMinutes = field(t('prepMinutes'), {type: 'number', value: draft.prepMinutes ?? ''}); prepMinutes.input.min = '1'; prepMinutes.input.step = '1';
 const servings = field(t('servings'), {type: 'number', value: draft.servings ?? ''}); servings.input.min = '0'; servings.input.step = 'any';
 const picker = tagPicker(tags, draft.tagIds ?? [], onDirty);
 for (const item of [source, sourceUrl, prepMinutes, servings]) item.input.addEventListener('input', onDirty);
 const photo = field(t('photo'), {type: 'file'}); photo.input.accept = 'image/*';
 const preview = element('div', null, 'photo-preview'); let previewURL = imageURL, ownedURL = null, busy = false;
 function showPreview() { preview.replaceChildren(); adjust.hidden = !previewURL; if (previewURL) { const image = element('img', null, 'recipe-image'); image.src = previewURL; image.alt = t('photo'); preview.append(image); } }
 const adjust = button(t('photoEditor'), () => void choosePhoto(async () => {
  const response = await fetch(previewURL); if (!response.ok) throw new Error('imageInvalid'); return response.blob();
 }));
 showPreview();
 const remove = button(t('removePhoto'), () => { draft.photo = null; previewURL = null; photo.input.value = ''; onDirty(); showPreview(); });
 const status = element('p', initialError ? errorText(new Error(initialError)) : '', 'error'); status.setAttribute('role', 'alert');
 const submit = element('button', t('save'), 'button button-primary'); submit.type = 'submit';
 const cancel = button(t('cancel'), onCancel);
 const reload = button(t('reload'), onReload); reload.hidden = initialError !== 'conflict';
 const actions = element('div', null, 'toolbar'); actions.append(submit, cancel, reload);
 form.append(title.label, picker, source.label, sourceUrl.label, prepMinutes.label, servings.label, photo.label, preview, adjust, remove, ingredients, steps.label, notes.label, status, actions); root.append(form);
 function controls() {
  form.querySelectorAll('input,textarea,button').forEach(node => node.disabled = busy);
  form.querySelectorAll('input,textarea').forEach(node => node.disabled = busy || !online);
  ingredients.setDisabled(busy || !online);
  submit.disabled = busy || !online; photo.input.disabled = busy || !online; remove.disabled = busy || !online; adjust.disabled = busy || !online;
 }
 function setBusy(value) { busy = value; controls(); onBusy(value); }
 title.input.addEventListener('input', onDirty);
 async function choosePhoto(getFile) {
  if (busy || !online) return;
  setBusy(true); status.textContent = t('working');
  try {
   const prepared = await onPhoto(await getFile());
   if (!prepared) { status.textContent = ''; return; }
   draft.photo = prepared;
   if (ownedURL) URL.revokeObjectURL(ownedURL);
   ownedURL = URL.createObjectURL(prepared.blob); previewURL = ownedURL; showPreview(); onDirty(); status.textContent = '';
  } catch (error) { status.textContent = errorText(error); }
  finally { photo.input.value = ''; setBusy(false); }
 }
 photo.input.addEventListener('change', () => {
  const file = photo.input.files[0]; if (file) void choosePhoto(async () => file);
 });
 form.addEventListener('submit', async event => {
  event.preventDefault(); if (busy || !online) return;
  const lines = value => value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  Object.assign(draft, {title: title.input.value, ingredients: ingredients.values(), steps: lines(steps.input.value), notes: notes.input.value});
  if (!draft.title.trim()) { status.textContent = t('titleRequired'); title.input.focus(); return; }
  const url = sourceUrl.input.value.trim();
  const minutes = prepMinutes.input.value === '' ? null : Number(prepMinutes.input.value);
  const portions = servings.input.value === '' ? null : Number(servings.input.value);
  if (url && !safeSourceURL(url)) { status.textContent = t('sourceUrlInvalid'); sourceUrl.input.focus(); return; }
  if (prepMinutes.input.validity.badInput || servings.input.validity.badInput || (minutes !== null && (!Number.isInteger(minutes) || minutes <= 0)) || (portions !== null && (!Number.isFinite(portions) || portions <= 0))) { status.textContent = t('recipeNumbersInvalid'); return; }
  Object.assign(draft, {tagIds: picker.values(), source: source.input.value.trim(), sourceUrl: url, prepMinutes: minutes, servings: portions});
  setBusy(true); status.textContent = t('working');
  try { await onSave(draft); }
  catch (error) { status.textContent = errorText(error); reload.hidden = error.message !== 'conflict'; }
  finally { setBusy(false); }
 });
 root.setOnline = value => { online = value; controls(); };
 root.setPhoto = url => { if (draft.photo === undefined) { previewURL = url; showPreview(); } };
 root.dispose = () => { if (ownedURL) URL.revokeObjectURL(ownedURL); };
 controls(); return root;
}
