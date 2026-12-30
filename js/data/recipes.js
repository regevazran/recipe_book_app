import {Tags} from './tags.js';
import {validId, verifySession} from './auth.js';
import {ownerKey, listCached, replaceCached, cachedPhoto, cachePhoto} from './cache.js';
export function validateRecipe(data) {
 if (data?.schemaVersion !== 1 || !validId(data.id) || typeof data.title !== 'string'
  || !Array.isArray(data.ingredients) || !data.ingredients.every(x => typeof x === 'string')
  || !Array.isArray(data.steps) || !data.steps.every(x => typeof x === 'string') || typeof data.notes !== 'string'
  || (data.imageExt !== null && !['webp', 'jpg'].includes(data.imageExt))
  || (data.imageExt !== null && !validId(data.imageVersion))
  || (data.imageExt === null && data.imageVersion !== null)) throw new Error('schema');
 if (data.favorite !== undefined && typeof data.favorite !== 'boolean') throw new Error('schema');
 if (data.tagIds !== undefined && (!Array.isArray(data.tagIds) || !data.tagIds.every(validId))) throw new Error('schema');
 if (['source', 'sourceUrl'].some(key => data[key] !== undefined && typeof data[key] !== 'string')) throw new Error('schema');
 if (data.sourceUrl && !safeSourceURL(data.sourceUrl)) throw new Error('sourceUrlInvalid');
 if (['prepMinutes', 'servings'].some(key => data[key] != null && (!Number.isFinite(data[key]) || data[key] <= 0 || (key === 'prepMinutes' && !Number.isInteger(data[key]))))) throw new Error('recipeNumbersInvalid');
 return data;
}
export class Recipes {
 constructor(client, session, isActive) { this.client = client; this.session = session; this.active = isActive; this.owner = ownerKey(session); this.base = '/users/' + session.username; this.tags = new Tags(client, session, isActive); }
 checkActive() { if (!this.active()) throw new Error('sessionExpired'); }
 path(id) { if (!validId(id)) throw new Error('missing'); return this.base + '/recipes/' + id + '.json'; }
 imagePath(data) { return this.base + '/images/' + data.id + '-' + data.imageVersion + '.' + data.imageExt; }
 async get(id) { const row = await this.client.downloadJSON(this.path(id)); validateRecipe(row.data); if (row.data.id !== id) throw new Error('schema'); return row; }
 async sync() {
  const catalog = await this.tags.fetch();
  const old = new Map((await listCached(this.owner)).map(row => [row.data.id, row]));
  let entries;
  try { entries = await this.client.list(this.base + '/recipes'); } catch (error) { if (error.message !== 'missing') throw error; entries = []; }
  const files = entries.filter(entry => entry['.tag'] === 'file' && entry.name.endsWith('.json') && validId(entry.name.slice(0, -5)));
  const records = new Array(files.length); let next = 0, failed = null, changed = files.length !== old.size;
  // Bound network pressure. After a failure, drain in-flight reads before releasing the owner's lock.
  const worker = async () => {
   while (!failed && next < files.length) {
    const index = next++, entry = files[index], id = entry.name.slice(0, -5), prior = old.get(id);
    try {
     this.checkActive();
     if (prior?.rev === entry.rev) records[index] = prior;
     else { changed = true; records[index] = await this.get(id); }
    } catch (error) { failed ??= error; }
   }
  };
  await Promise.all(Array.from({length: Math.min(4, files.length)}, worker));
  if (failed) throw failed;
  this.checkActive(); if (changed) await replaceCached(this.owner, records); await this.tags.accept(catalog); return records;
 }
 async photo(data, online) {
  if (!data.imageVersion) return null;
  const stored = await cachedPhoto(this.owner, data); if (stored || !online) return stored;
  const response = await this.client.request('files/download', {path: this.imagePath(data)}, {content: true});
  const blob = await response.blob(); this.checkActive();
  // An in-flight request must not recreate a removed/old photo after a sync.
  const rows = await listCached(this.owner); this.checkActive();
  if (rows.some(row => row.data.id === data.id && row.data.imageVersion === data.imageVersion)) await cachePhoto(this.owner, data, blob);
  return blob;
 }
 async save(draft, original, operation = {}) {
  this.checkActive(); await verifySession(this.client, this.session); this.checkActive();
  if (!draft.title.trim()) throw new Error('titleRequired');
  const data = {...draft}; delete data.photo;
  data.title = data.title.trim(); data.updatedAt = operation.time ?? new Date().toISOString();
  if (!original) { data.id = operation.id ?? crypto.randomUUID(); data.createdAt = data.updatedAt; data.schemaVersion = 1; }
  let uploaded = false;
  if (draft.photo === null) { data.imageVersion = null; data.imageExt = null; }
  else if (draft.photo) {
   data.imageVersion = operation.imageVersion ?? crypto.randomUUID(); data.imageExt = draft.photo.ext;
   try { await this.client.request('files/upload', {path: this.imagePath(data), mode: 'add', autorename: false, strict_conflict: true}, {content: true, body: draft.photo.blob}); }
   catch (error) { if (error.message !== 'conflict' || !operation.imageVersion) throw error; }
   uploaded = true;
  }
  validateRecipe(data);
  let metadata;
  try { metadata = await this.client.uploadJSON(this.path(data.id), data, original?.rev ?? null); }
  catch (error) {
   // A response can be lost after Dropbox committed the write. Never delete its photo blindly.
   let current, known = false;
   try { current = await this.get(data.id); known = true; } catch (readError) { known = readError.message === 'missing'; }
   if (current && JSON.stringify(current.data) === JSON.stringify(data)) metadata = {rev: current.rev};
   else {
    if (uploaded && known && current?.data.imageVersion !== data.imageVersion) { try { await this.client.remove(this.imagePath(data)); } catch { /* Accepted orphan on cleanup failure. */ } }
    throw error;
   }
  }
  let warning = null;
  if (original?.data.imageVersion && original.data.imageVersion !== data.imageVersion) {
   try { await this.client.remove(this.imagePath(original.data)); } catch (error) { if (error.message !== 'missing') warning = 'imageCleanup'; }
  }
  this.checkActive();
  const rows = (await listCached(this.owner)).filter(row => row.data.id !== data.id);
  const record = {data, rev: metadata.rev}; rows.push(record); this.checkActive();
  try { await replaceCached(this.owner, rows); if (uploaded) await cachePhoto(this.owner, data, draft.photo.blob); }
  catch { warning = 'cacheWarning'; }
  return {record, warning};
 }
 async remove(original) {
  this.checkActive(); await verifySession(this.client, this.session); this.checkActive();
  let current;
  try { current = await this.get(original.data.id); } catch (error) { if (error.message === 'missing') throw new Error('conflict'); throw error; }
  if (current.rev !== original.rev) throw new Error('conflict');
  try { await this.client.remove(this.path(current.data.id), current.rev); }
  catch (error) { if (error.message === 'missing') throw new Error('conflict'); throw error; }
  let warning = null;
  if (current.data.imageVersion) { try { await this.client.remove(this.imagePath(current.data)); } catch (error) { if (error.message !== 'missing') warning = 'imageCleanup'; } }
  this.checkActive();
  try { const rows = (await listCached(this.owner)).filter(row => row.data.id !== current.data.id); this.checkActive(); await replaceCached(this.owner, rows); }
  catch { warning = 'cacheWarning'; }
  return warning;
 }
}
export function blankRecipe() { return {schemaVersion: 1, title: '', ingredients: [], steps: [], notes: '', imageExt: null, imageVersion: null}; }

export function safeSourceURL(value) {
 try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null; } catch { return null; }
}
