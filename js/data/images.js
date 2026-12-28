export async function loadPhoto(file) {
 let image, objectURL;
 try {
  try { image = await createImageBitmap(file, {imageOrientation: 'from-image'}); }
  catch {
   objectURL = URL.createObjectURL(file); image = new Image(); image.src = objectURL;
   await image.decode();
  }
  const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
  if (!width || !height) throw new Error();
  return {image, width, height, dispose() { image.close?.(); if (objectURL) URL.revokeObjectURL(objectURL); }};
 } catch {
  image?.close?.(); if (objectURL) URL.revokeObjectURL(objectURL);
  throw new Error('imageInvalid');
 }
}
// The same source rectangle drives both preview and saved pixels.
export function photoCrop(width, height, zoom = 1, x = 0.5, y = 0.5) {
 const w = Math.min(width, height * 4 / 3) / zoom, h = w * 3 / 4;
 return {x: (width - w) * x, y: (height - h) * y, width: w, height: h};
}
export async function preparePhoto(file, crop = null) {
 const source = await loadPhoto(file);
 try {
  const {image, width, height} = source;
  const rect = crop ?? {x: 0, y: 0, width, height};
  if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) || rect.x < 0 || rect.y < 0
   || rect.width <= 0 || rect.height <= 0 || rect.x + rect.width > width + 0.01 || rect.y + rect.height > height + 0.01) throw new Error();
  const scale = Math.min(1, 1200 / Math.max(rect.width, rect.height));
  const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(rect.width * scale)); canvas.height = Math.max(1, Math.round(rect.height * scale));
  canvas.getContext('2d').drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, canvas.width, canvas.height);
  const encode = type => new Promise(resolve => canvas.toBlob(resolve, type, 0.8));
  let blob = await encode('image/webp'), ext = 'webp';
  if (!blob || blob.type !== 'image/webp') { blob = await encode('image/jpeg'); ext = 'jpg'; }
  if (!blob) throw new Error();
  return {blob, ext};
 } catch { throw new Error('imageInvalid'); }
 finally { source.dispose(); }
}
