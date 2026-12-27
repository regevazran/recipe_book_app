import {unseal} from './envelope.js';
import {Dropbox} from './dropbox.js';
const databaseName = 'recipe-book:' + new URL('../../', import.meta.url).pathname;
async function storage(mode, callback) {
 try {
  const db = await new Promise((resolve, reject) => {
   const req = indexedDB.open(databaseName, 1);
   req.onupgradeneeded = () => req.result.createObjectStore('access');
   req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
  });
  try {
   return await new Promise((resolve, reject) => {
    const tx = db.transaction('access', mode); const req = callback(tx.objectStore('access'));
    tx.oncomplete = () => resolve(req.result); tx.onerror = tx.onabort = () => reject(tx.error);
   });
  } finally { db.close(); }
 } catch { throw new Error('storage'); }
}
export const savedCode = () => storage('readonly', s => s.get('familyKey'));
export const forgetCode = () => storage('readwrite', s => s.clear());
export async function restoreAccess(code, config) {
 return new Dropbox(config.DROPBOX_APP_KEY, await unseal(code, config.DROPBOX_TOKEN_ENVELOPE));
}
export async function activate(code, config) {
 const token = await unseal(code, config.DROPBOX_TOKEN_ENVELOPE);
 const client = new Dropbox(config.DROPBOX_APP_KEY, token);
 try {
  await client.check();
  await storage('readwrite', s => s.put(code, 'familyKey'));
  return client;
 } catch (error) { client.clear(); throw error; }
}
export function consumeAccessFragment() {
 if (!location.hash.startsWith('#access=')) return null;
 const fragment = location.hash.slice(8);
 history.replaceState(null, '', location.pathname + location.search);
 return fragment;
}
