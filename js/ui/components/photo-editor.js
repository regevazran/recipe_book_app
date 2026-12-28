import {loadPhoto, preparePhoto} from '../../data/images.js';
import {element, button} from '../dom.js';
import {t, errorText} from '../../i18n/index.js';

export async function editPhoto(file) {
 const source = await loadPhoto(file);
 // Keep a small drawing surface for gestures; encode from the original only on confirmation.
 const preview = document.createElement('canvas');
 const previewScale = Math.min(1, 1600 / Math.max(source.width, source.height));
 preview.width = Math.max(1, Math.round(source.width * previewScale)); preview.height = Math.max(1, Math.round(source.height * previewScale));
 preview.getContext('2d').drawImage(source.image, 0, 0, preview.width, preview.height); source.dispose();
 return new Promise((resolve, reject) => {
  const dialog = element('dialog', null, 'dialog photo-editor'), body = element('div', null, 'stack');
  const title = element('h2', t('photoEditor')); title.id = 'photo-editor-title'; dialog.setAttribute('aria-labelledby', title.id);
  const hint = element('p', t('cropHint')); hint.id = 'photo-editor-hint';
  const canvas = element('canvas', null, 'crop-stage'); canvas.tabIndex = 0;
  canvas.setAttribute('role', 'group'); canvas.setAttribute('aria-label', t('photoPreview'));
  canvas.setAttribute('aria-description', t('cropKeyboard')); canvas.setAttribute('aria-describedby', hint.id);
  const selection = element('p', '', 'crop-selection'); selection.setAttribute('aria-live', 'polite');
  const status = element('p', '', 'error'); status.setAttribute('role', 'alert');
  const full = () => ({x: 0, y: 0, width: source.width, height: source.height});
  let area = full(), layout, gesture, result = null, saving = false;
  const pointers = new Map(), clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const colors = () => {
   const style = getComputedStyle(canvas);
   return name => style.getPropertyValue('--crop-' + name).trim();
  };
  function announce() {
   selection.textContent = t('cropSelection', {width: Math.round(area.width / source.width * 100), height: Math.round(area.height / source.height * 100)});
  }
  function draw() {
   const bounds = canvas.getBoundingClientRect(); if (!bounds.width || !bounds.height) return;
   const css = colors(), padding = Number(css('hit-radius')) / 2;
   const scale = Math.min((bounds.width - padding * 2) / source.width, (bounds.height - padding * 2) / source.height);
   if (scale <= 0) return;
   layout = {scale, x: (bounds.width - source.width * scale) / 2, y: (bounds.height - source.height * scale) / 2};
   const ratio = window.devicePixelRatio || 1;
   canvas.width = Math.round(bounds.width * ratio); canvas.height = Math.round(bounds.height * ratio);
   const ctx = canvas.getContext('2d'); ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
   const {x: ix, y: iy} = layout, iw = source.width * scale, ih = source.height * scale;
   ctx.drawImage(preview, ix, iy, iw, ih);
   const x = ix + area.x * scale, y = iy + area.y * scale, w = area.width * scale, h = area.height * scale;
   ctx.fillStyle = css('shade');
   ctx.fillRect(ix, iy, iw, y - iy); ctx.fillRect(ix, y + h, iw, iy + ih - y - h);
   ctx.fillRect(ix, y, x - ix, h); ctx.fillRect(x + w, y, ix + iw - x - w, h);
   ctx.lineWidth = 1; ctx.strokeStyle = css('grid'); ctx.beginPath();
   for (const fraction of [1/3, 2/3]) {
    ctx.moveTo(x + w * fraction, y); ctx.lineTo(x + w * fraction, y + h);
    ctx.moveTo(x, y + h * fraction); ctx.lineTo(x + w, y + h * fraction);
   }
   ctx.stroke(); ctx.lineWidth = Number(css('line-width')); ctx.strokeStyle = css('line'); ctx.strokeRect(x, y, w, h);
   // A center mark makes the region being kept clear even on a busy photo.
   ctx.beginPath(); ctx.moveTo(x + w/2 - 5, y + h/2); ctx.lineTo(x + w/2 + 5, y + h/2);
   ctx.moveTo(x + w/2, y + h/2 - 5); ctx.lineTo(x + w/2, y + h/2 + 5); ctx.stroke();
   for (const [hx, hy] of [[x,y],[x+w,y],[x,y+h],[x+w,y+h]]) {
    ctx.beginPath(); ctx.arc(hx, hy, Number(css('handle-radius')), 0, Math.PI * 2);
    ctx.fillStyle = css('line'); ctx.fill(); ctx.strokeStyle = css('outline'); ctx.lineWidth = 1; ctx.stroke();
   }
  }
  function point(event) {
   const bounds = canvas.getBoundingClientRect();
   return {x: (event.clientX - bounds.left - layout.x) / layout.scale, y: (event.clientY - bounds.top - layout.y) / layout.scale};
  }
  // Source-relative limits stay stable when the phone rotates during editing.
  const minimum = () => ({width: Math.min(source.width, Math.max(1, source.width * 0.03)), height: Math.min(source.height, Math.max(1, source.height * 0.03))});
  function move(base, dx, dy) {
   area = {...base, x: clamp(base.x + dx, 0, source.width - base.width), y: clamp(base.y + dy, 0, source.height - base.height)};
  }
  function scaleArea(base, factor, dx = 0, dy = 0) {
   const min = minimum();
   factor = clamp(factor, Math.max(min.width/base.width, min.height/base.height), Math.min(source.width/base.width, source.height/base.height));
   const width = base.width * factor, height = base.height * factor;
   area = {width, height, x: clamp(base.x + (base.width-width)/2 + dx, 0, source.width-width), y: clamp(base.y + (base.height-height)/2 + dy, 0, source.height-height)};
  }
  function hit(p) {
   const radius = Number(colors()('hit-radius')) / layout.scale;
   const corners = [['nw',area.x,area.y],['ne',area.x+area.width,area.y],['sw',area.x,area.y+area.height],['se',area.x+area.width,area.y+area.height]];
   const nearest = corners.map(([mode,x,y]) => ({mode, distance: Math.hypot(p.x-x,p.y-y)})).sort((a,b)=>a.distance-b.distance)[0];
   if (nearest.distance <= radius) return nearest.mode;
   return p.x >= area.x && p.x <= area.x+area.width && p.y >= area.y && p.y <= area.y+area.height ? 'move' : null;
  }
  const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
  const center = (a,b) => ({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
  function beginPinch() {
   const [a,b] = [...pointers.values()];
   gesture = {mode:'pinch', base:{...area}, distance:Math.max(1,distance(a,b)), point:center(a,b)};
  }
  canvas.addEventListener('pointerdown', event => {
   if (saving || !layout || pointers.size >= 2 || (event.pointerType === 'mouse' && event.button !== 0)) return;
   const p = point(event), mode = hit(p); if (!pointers.size && !mode) return;
   event.preventDefault(); canvas.focus({preventScroll:true}); pointers.set(event.pointerId,p); canvas.setPointerCapture(event.pointerId);
   if (pointers.size === 2) beginPinch(); else gesture = {mode, base:{...area}, point:p};
  });
  canvas.addEventListener('pointermove', event => {
   if (saving || !gesture || !pointers.has(event.pointerId)) return;
   event.preventDefault(); const p = point(event); pointers.set(event.pointerId,p);
   const {base, mode, point:start} = gesture;
   if (mode === 'pinch') {
    const [a,b] = [...pointers.values()], mid = center(a,b);
    scaleArea(base,distance(a,b)/gesture.distance,mid.x-start.x,mid.y-start.y);
   } else if (mode === 'move') move(base,p.x-start.x,p.y-start.y);
   else {
    const min = minimum(), dx = p.x-start.x, dy = p.y-start.y;
    let left=base.x, top=base.y, right=base.x+base.width, bottom=base.y+base.height;
    if (mode.includes('w')) left=clamp(left+dx,0,right-min.width); else right=clamp(right+dx,left+min.width,source.width);
    if (mode.includes('n')) top=clamp(top+dy,0,bottom-min.height); else bottom=clamp(bottom+dy,top+min.height,source.height);
    area={x:left,y:top,width:right-left,height:bottom-top};
   }
   draw();
  });
  function endPointer(event) {
   if (!pointers.delete(event.pointerId)) return;
   if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
   gesture = pointers.size ? {mode:'move',base:{...area},point:[...pointers.values()][0]} : null;
   announce();
  }
  for (const name of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(name,endPointer);
  function adjust(factor) { if (!saving && layout) { scaleArea(area,factor); draw(); announce(); } }
  function reset() { if (!saving) { area=full(); pointers.clear(); gesture=null; draw(); announce(); } }
  canvas.addEventListener('keydown', event => {
   if (saving || !layout) return;
   const dx = ({ArrowLeft:-1,ArrowRight:1}[event.key] || 0) * source.width/100;
   const dy = ({ArrowUp:-1,ArrowDown:1}[event.key] || 0) * source.height/100;
   if (dx || dy) {
    event.preventDefault();
    if (event.shiftKey) {
     const min=minimum(); area={...area,width:clamp(area.width+dx,min.width,source.width-area.x),height:clamp(area.height+dy,min.height,source.height-area.y)};
    } else move(area,dx,dy);
    draw(); announce();
   } else if (['+','=','-','Home'].includes(event.key)) { event.preventDefault(); if (event.key==='Home') reset(); else adjust(event.key==='-' ? 1.1 : 1/1.1); }
  });
  const smaller = button('＋',()=>adjust(1/1.1)), larger = button('−',()=>adjust(1.1));
  smaller.setAttribute('aria-label',t('cropSmaller')); larger.setAttribute('aria-label',t('cropLarger'));
  smaller.title=t('cropSmaller'); larger.title=t('cropLarger');
  const controls = element('div',null,'toolbar crop-controls'); controls.append(smaller,larger,button(t('cropFull'),reset));
  const cancel=button(t('cancel'),()=>dialog.close());
  const accept=button(t('usePhoto'),async()=>{
   if (saving) return; saving=true; pointers.clear(); gesture=null; status.textContent=t('working');
   dialog.querySelectorAll('button').forEach(node=>node.disabled=true); canvas.setAttribute('aria-disabled','true');
   try { result=await preparePhoto(file,{...area}); dialog.close(); }
   catch (error) { status.textContent=errorText(error); }
   finally { saving=false; dialog.querySelectorAll('button').forEach(node=>node.disabled=false); canvas.removeAttribute('aria-disabled'); }
  },{primary:true});
  const actions=element('div',null,'toolbar crop-actions'); actions.append(cancel,accept);
  body.append(title,hint,canvas,controls,selection,status,actions); dialog.append(body); document.body.append(dialog);
  const observer=new ResizeObserver(()=>{ pointers.clear(); gesture=null; draw(); });
  dialog.addEventListener('cancel',event=>{if(saving)event.preventDefault();});
  dialog.addEventListener('close',()=>{observer.disconnect(); pointers.clear(); dialog.remove(); preview.width=preview.height=1; resolve(result);},{once:true});
  try { dialog.showModal(); draw(); announce(); observer.observe(canvas); canvas.focus({preventScroll:true}); }
  catch(error) { observer.disconnect(); dialog.remove(); reject(error); }
 });
}
