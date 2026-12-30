import {validId, verifySession} from './auth.js';
import {cacheCatalog, readCatalog, ownerKey} from './cache.js';
export const defaultTags = () => ['ראשונות וסלטים', 'מרקים', 'עיקריות', 'תוספות', 'מאפים מלוחים', 'קינוחים ועוגות'].map((name, i) => ({id: '00000000-0000-4000-8000-00000000000' + i, name}));
export function validateTags(data) {
 if (data?.schemaVersion !== 1 || !Array.isArray(data.tags) || data.tags.some(tag => !validId(tag?.id) || typeof tag.name !== 'string' || !tag.name.trim() || tag.name.length > 80)
  || new Set(data.tags.map(tag => tag.id)).size !== data.tags.length
  || new Set(data.tags.map(tag => tag.name.normalize('NFKC').trim().toLowerCase())).size !== data.tags.length) throw new Error('tagsInvalid');
 return data;
}
export class Tags {
 constructor(client, session, active) { this.client = client; this.session = session; this.active = active; this.owner = ownerKey(session); this.path = '/users/' + session.username + '/tags.json'; this.record = {data: {schemaVersion: 1, tags: defaultTags()}, rev: null}; }
 check() { if (!this.active()) throw new Error('sessionExpired'); }
 async cached() { this.record = await readCatalog(this.owner) ?? this.record; }
 async fetch() {
  this.check();
  try { const row = await this.client.downloadJSON(this.path); validateTags(row.data); this.check(); return row; }
  catch (error) { if (error.message !== 'missing') throw error; return {data: {schemaVersion: 1, tags: defaultTags()}, rev: null}; }
 }
 async accept(row) { this.check(); if (JSON.stringify(this.record) !== JSON.stringify(row)) await cacheCatalog(this.owner, row); this.record = row; }
 async save(tags, original) {
  this.check(); await verifySession(this.client, this.session); this.check();
  const data = validateTags({schemaVersion: 1, tags: tags.map(tag => ({id: tag.id, name: tag.name.trim()}))});
  let metadata;
  try { metadata = await this.client.uploadJSON(this.path, data, original.rev); }
  catch (error) {
   const current = await this.fetch().catch(() => null);
   if (current && JSON.stringify(current.data) === JSON.stringify(data)) metadata = current;
   else { if (error.message === 'conflict') throw new Error('tagsConflict'); throw error; }
  }
  this.check(); this.record = {data, rev: metadata.rev};
  try { await cacheCatalog(this.owner, this.record); return null; } catch { return 'cacheWarning'; }
 }
}
