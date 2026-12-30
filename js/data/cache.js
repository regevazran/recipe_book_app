export const namespace = 'recipe-book:' + new URL('../../', import.meta.url).pathname;
const name = namespace + ':cache';
async function transaction(stores, mode, work) {
 let db;
 try {
  db = await new Promise((resolve, reject) => {
   const request = indexedDB.open(name, 3);
   request.onupgradeneeded = () => {
    if (!request.result.objectStoreNames.contains('catalogs')) request.result.createObjectStore('catalogs', {keyPath: 'owner'});
    if (!request.result.objectStoreNames.contains('pending')) request.result.createObjectStore('pending', {keyPath: 'owner'});
    if (!request.result.objectStoreNames.contains('recipes')) request.result.createObjectStore('recipes', {keyPath: ['owner', 'id']});
    if (!request.result.objectStoreNames.contains('photos')) request.result.createObjectStore('photos', {keyPath: ['owner', 'id', 'version']});
   };
   request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
  return await new Promise((resolve, reject) => {
   const tx = db.transaction(stores, mode); let result;
   work(tx, value => { result = value; });
   tx.oncomplete = () => resolve(result); tx.onerror = tx.onabort = () => reject(tx.error);
  });
 } catch { throw new Error('storage'); } finally { db?.close(); }
}
export const ownerKey = session => session.username + ':' + session.accountId;
export async function listCached(owner) {
 return transaction(['recipes'], 'readonly', (tx, done) => {
  const request = tx.objectStore('recipes').getAll();
  request.onsuccess = () => done(request.result.filter(row => row.owner === owner).map(row => ({data: row.data, rev: row.rev})));
 });
}
export async function replaceCached(owner, records) {
 const live = new Map(records.map(row => [row.data.id, row.data.imageVersion]));
 return transaction(['recipes', 'photos'], 'readwrite', tx => {
  for (const storeName of ['recipes', 'photos']) {
   const store = tx.objectStore(storeName); const cursor = store.openCursor();
   cursor.onsuccess = () => {
    const item = cursor.result; if (!item) return;
    const row = item.value;
    if (row.owner === owner && (!live.has(row.id) || (storeName === 'photos' && live.get(row.id) !== row.version))) item.delete();
    item.continue();
   };
  }
  for (const row of records) tx.objectStore('recipes').put({owner, id: row.data.id, ...row});
 });
}
export const clearCache = (owner = null) => transaction(['recipes', 'photos', 'pending', 'catalogs'], 'readwrite', tx => {
 for (const name of ['recipes', 'photos', 'pending', 'catalogs']) {
  const store = tx.objectStore(name);
  if (owner === null) { store.clear(); continue; }
  const cursor = store.openCursor();
  cursor.onsuccess = () => { const row = cursor.result; if (!row) return; if (row.value.owner === owner) row.delete(); row.continue(); };
 }
});
export const cachedPhoto = (owner, recipe) => transaction(['photos'], 'readonly', (tx, done) => {
 const request = tx.objectStore('photos').get([owner, recipe.id, recipe.imageVersion]);
 request.onsuccess = () => done(request.result?.blob ?? null);
});
export const cachePhoto = (owner, recipe, blob) => transaction(['photos'], 'readwrite', tx => {
 tx.objectStore('photos').put({owner, id: recipe.id, version: recipe.imageVersion, blob});
});

export async function storePending(owner, task) {
 const written = await transaction(['pending'], 'readwrite', (tx, done) => {
  const store = tx.objectStore('pending'), request = store.get(owner);
  request.onsuccess = () => {
   if (request.result && request.result.task.token !== task.token) { done(false); return; }
   try { store.put({owner, task}); done(true); } catch { tx.abort(); }
  };
 });
 if (!written) throw new Error('pendingElsewhere');
}
export const deletePending = owner => transaction(['pending'], 'readwrite', tx => tx.objectStore('pending').delete(owner));
export const readPending = owner => transaction(['pending'], 'readonly', (tx, done) => {
 const request = tx.objectStore('pending').get(owner); request.onsuccess = () => done(request.result?.task ?? null);
});

// Serialize a user's writes across tabs. Locks are released by the browser on close/crash.
export async function withOwnerLock(owner, action) {
 if (!navigator.locks?.request) throw new Error('browserUpdate');
 return navigator.locks.request(namespace + ':write:' + owner, {ifAvailable: true}, lock => {
  if (!lock) throw new Error('pendingElsewhere');
  return action();
 });
}

export const readCatalog = owner => transaction(['catalogs'], 'readonly', (tx, done) => {
 const request = tx.objectStore('catalogs').get(owner); request.onsuccess = () => done(request.result?.record ?? null);
});
export const cacheCatalog = (owner, record) => transaction(['catalogs'], 'readwrite', tx => tx.objectStore('catalogs').put({owner, record}));
