export async function preparePhoto(file) {
 let image, objectURL;
 try {
  try { image = await createImageBitmap(file, {imageOrientation: 'from-image'}); }
  catch {
   objectURL = URL.createObjectURL(file); image = new Image(); image.src = objectURL;
   await image.decode();
  }
  const width = image.width || image.naturalWidth, height = image.height || image.naturalHeight;
  if (!width || !height) throw new Error();
  const scale = Math.min(1, 1200 / Math.max(width, height));
  const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  const encode = type => new Promise(resolve => canvas.toBlob(resolve, type, 0.8));
  let blob = await encode('image/webp'), ext = 'webp';
  if (!blob || blob.type !== 'image/webp') { blob = await encode('image/jpeg'); ext = 'jpg'; }
  if (!blob) throw new Error();
  return {blob, ext};
 } catch { throw new Error('imageInvalid'); }
 finally { image?.close?.(); if (objectURL) URL.revokeObjectURL(objectURL); }
}
