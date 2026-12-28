import {loadPhoto, photoCrop, preparePhoto} from '../../data/images.js';
import {element, field, button} from '../dom.js';
import {t, errorText} from '../../i18n/index.js';

export async function editPhoto(file) {
 const source = await loadPhoto(file);
 return new Promise(resolve => {
  const dialog = element('dialog', null, 'dialog photo-editor');
  const body = element('div', null, 'stack');
  const title = element('h2', t('photoEditor')); title.id = 'photo-editor-title';
  dialog.setAttribute('aria-labelledby', title.id);
  const hint = element('p', t('cropHint')); hint.id = 'photo-editor-hint'; dialog.setAttribute('aria-describedby', hint.id);
  const canvas = element('canvas', null, 'crop-preview'); canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', t('photoPreview'));
  const crop = field(t('cropPhoto'), {type: 'checkbox'}); crop.label.classList.add('crop-toggle');
  const adjustments = element('div', null, 'stack');
  function slider(key, min, max, value, step) {
   const control = field(t(key), {type: 'range', value: String(value)});
   Object.assign(control.input, {min: String(min), max: String(max), step: String(step), dir: 'ltr'});
   adjustments.append(control.label); control.input.addEventListener('input', draw); return control.input;
  }
  const zoom = slider('cropZoom', 1, 3, 1, 0.01), x = slider('cropX', 0, 100, 50, 1), y = slider('cropY', 0, 100, 50, 1);
  const rect = () => crop.input.checked ? photoCrop(source.width, source.height, Number(zoom.value), Number(x.value) / 100, Number(y.value) / 100) : null;
  function draw() {
   adjustments.hidden = !crop.input.checked;
   const area = rect() ?? {x: 0, y: 0, width: source.width, height: source.height};
   const scale = Math.min(1, 600 / Math.max(area.width, area.height));
   canvas.width = Math.max(1, Math.round(area.width * scale)); canvas.height = Math.max(1, Math.round(area.height * scale));
   canvas.getContext('2d').drawImage(source.image, area.x, area.y, area.width, area.height, 0, 0, canvas.width, canvas.height);
  }
  crop.input.addEventListener('change', draw);
  const status = element('p', '', 'error'); status.setAttribute('role', 'alert');
  let result = null, saving = false;
  const cancel = button(t('cancel'), () => dialog.close());
  const accept = button(t('usePhoto'), async () => {
   if (saving) return; saving = true; status.textContent = t('working');
   dialog.querySelectorAll('input,button').forEach(node => node.disabled = true);
   try { result = await preparePhoto(file, rect()); dialog.close(); }
   catch (error) { status.textContent = errorText(error); }
   finally { saving = false; dialog.querySelectorAll('input,button').forEach(node => node.disabled = false); }
  }, {primary: true});
  const actions = element('div', null, 'toolbar'); actions.append(cancel, accept);
  body.append(title, hint, canvas, crop.label, adjustments, status, actions); dialog.append(body); document.body.append(dialog);
  dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  dialog.addEventListener('close', () => { source.dispose(); dialog.remove(); resolve(result); }, {once: true});
  draw(); dialog.showModal(); accept.focus();
 });
}
