import {consumeAccessFragment, savedCode, forgetCode, activate, restoreAccess} from './data/access.js';
import {validateConfig} from './data/envelope.js';
import {currentSession, setSession, register, login, verifySession, deleteUser} from './data/auth.js';
import {clearCache, listCached, replaceCached, ownerKey, storePending, readPending, deletePending, withOwnerLock} from './data/cache.js';
import {Recipes, blankRecipe} from './data/recipes.js';
import {editPhoto} from './ui/components/photo-editor.js';
import {state} from './state.js';
import {route, navigate} from './router.js';
import {accessScreen} from './ui/screens/access.js';
import {authScreen} from './ui/screens/auth.js';
import {homeScreen} from './ui/screens/home.js';
import {recipeView} from './ui/screens/recipe-view.js';
import {recipeEdit} from './ui/screens/recipe-edit.js';
import {adminScreen} from './ui/screens/admin.js';
import {header} from './ui/components/header.js';
import {banner} from './ui/components/banner.js';
import {confirmDialog} from './ui/components/dialog.js';
import {element, button} from './ui/dom.js';
import {t, errorText} from './i18n/index.js';
// Consume the capability before loading config, routing, or any remote request.
let incoming = consumeAccessFragment();
const root = document.getElementById('app');
const heading = element('div'), messages = element('div'), content = element('div'); root.replaceChildren(heading, messages, content);
let config, client, repository, screen, generation = 0, imageURLs = [], observer, waitingWorker;
let pendingTask = null, syncing = null, uploading = false;
let lastHash = location.hash, routing = false, connecting;
const configIdentity = value => JSON.stringify([value.DROPBOX_APP_KEY, value.DROPBOX_TOKEN_ENVELOPE]);
function makeRepository() {
 if (!state.session || !client) { repository = null; return; }
 const session = state.session, epoch = state.epoch;
 repository = new Recipes(client, session, () => state.epoch === epoch && state.session?.accountId === session.accountId);
}
function setBusy(value) { state.busy = value; refreshShell(); if (!value && resumeNeeded) scheduleResume(); }
function refreshShell() {
 heading.replaceChildren(header({session: state.session, admin: config?.ADMIN_USERNAME, busy: state.busy,
  onHome: () => navigate('home'), onAdmin: () => navigate('admin'), onLogout: () => void perform(logout), onForget: () => void perform(forget)}));
 messages.replaceChildren(banner({offline: state.activated && !state.online, message: state.notice, busy: state.busy,
  onRetry: () => void perform(async () => { await connect(); if (!editing() && !state.dirty) await render(); }),
  onUpdate: waitingWorker ? () => void updateApp() : null,
  pending: pendingTask ? {saving: pendingTask.status === 'saving', conflict: pendingTask.error === 'conflict', reload: () => void perform(reloadConflict), error: pendingTask.error ? errorText(new Error(pendingTask.error)) : '',
   retry: () => { if (state.online && !state.dirty && !state.busy) void runPending(); },
   edit: () => navigate('edit/' + pendingTask.operation.id), discard: () => void perform(discardTask)} : null}));
 screen?.setOnline?.(state.online && !state.busy);
}
async function loadConfig() {
 delete window.CONFIG;
 await new Promise((resolve, reject) => {
  const script = document.createElement('script'); script.src = './config.js?v=' + Date.now();
  script.onload = () => { script.remove(); resolve(); }; script.onerror = () => { script.remove(); reject(new Error('config')); };
  document.head.append(script);
 });
 return validateConfig(window.CONFIG);
}
async function endSession(all = false) {
 pendingTask = null;
 const previous = state.session; state.epoch++; state.session = null; state.records = []; state.dirty = false;
 client?.clear(); client = null; repository = null; setSession(null);
 await clearCache(all ? null : previous ? ownerKey(previous) : null);
}
async function logout() {
 if (!state.session) return;
 return withOwnerLock(ownerKey(state.session), logoutLocked);
}
async function logoutLocked() {
 if (state.session) pendingTask = await readPending(ownerKey(state.session));
 if (pendingTask) { state.notice = t('pendingLeave'); return; }
 if (state.dirty && !await confirmDialog(t('discard'))) return;
 await endSession();
 navigate('login');
}
async function forget() {
 if (!state.session) return forgetLocked();
 return withOwnerLock(ownerKey(state.session), forgetLocked);
}
async function forgetLocked() {
 if (state.session) pendingTask = await readPending(ownerKey(state.session));
 if (pendingTask) { state.notice = t('pendingLeave'); return; }
 if (!await confirmDialog(t('confirmForget'))) return;
 state.activated = false; state.online = false;
 await forgetCode(); await endSession(true); state.notice = ''; navigate('access');
}
async function failure(error) {
 if (error.message === 'sessionExpired') { await endSession(); state.notice = t('sessionExpired'); navigate('login'); }
 else if (['invalid', 'revoked'].includes(error.message)) {
  state.activated = false; state.online = false;
  await forgetCode(); await endSession(true); state.notice = errorText(error); navigate('access');
 } else if (['network', 'api', 'config'].includes(error.message)) { state.online = false; state.notice = errorText(error); }
 refreshShell();
}
async function perform(action) {
 if (state.busy) return;
 setBusy(true);
 try { if (syncing) await syncing; await action(); } catch (error) { await failure(error); state.notice = errorText(error); }
 finally { setBusy(false); }
}
async function connect(refreshConfig = true) {
 if (connecting) return connecting;
 connecting = (async () => {
  state.online = false; refreshShell();
  try {
   const fresh = refreshConfig ? await loadConfig() : config;
   if (config && configIdentity(config) !== configIdentity(fresh)) {
    config = fresh; state.activated = false; await forgetCode(); await endSession(true); throw new Error('invalid');
   }
   config = fresh;
   const code = await savedCode(); if (!code) return;
   client ??= await restoreAccess(code, config); state.activated = true;
   if (state.session) await verifySession(client, state.session); else await client.check();
   state.online = true; state.notice = ''; makeRepository();
   if (state.session) await refreshRecords();
  } catch (error) { await failure(error); if (!state.notice) state.notice = errorText(error); }
  finally { refreshShell(); }
 })().finally(() => { connecting = null; });
 return connecting;
}
function visibleRecords() {
 if (!pendingTask) return state.records;
 const data = {...pendingTask.draft, id: pendingTask.operation.id, updatedAt: pendingTask.operation.time}; delete data.photo;
 if (pendingTask.draft.photo === null) { data.imageVersion = null; data.imageExt = null; }
 else if (pendingTask.draft.photo) { data.imageVersion = pendingTask.operation.imageVersion; data.imageExt = pendingTask.draft.photo.ext; }
 return [...state.records.filter(row => row.data.id !== data.id), {data, rev: pendingTask.original?.rev ?? null}];
}
async function refreshRecords() {
 if (!repository || syncing || pendingTask?.status === 'saving') return syncing;
 const repo = repository, epoch = state.epoch;
 syncing = withOwnerLock(ownerKey(state.session), () => repo.sync()).then(records => {
  if (epoch === state.epoch) state.records = records;
 }).catch(async error => { if (epoch === state.epoch && error.message !== 'pendingElsewhere') await failure(error); }).finally(() => { syncing = null; });
 return syncing;
}
async function afterMutation(warning) {
 state.notice = warning ? t(warning) : t('saved');
 // Local commit already happened. Reconcile the rest of the library without blocking navigation.
 void refreshRecords().then(() => { if (!state.dirty && !state.busy && route().name === 'home') void render(); });
}
async function queueSave(draft, original, expected) {
 if (syncing) await syncing;
 return withOwnerLock(ownerKey(state.session), async () => {
  await checkPending();
  if (taskIdentity(pendingTask) !== expected) throw new Error('pendingElsewhere');
  await queueSaveLocked(draft, original);
 });
}
async function queueSaveLocked(draft, original) {
 if (pendingTask?.error === 'conflict') throw new Error('conflict');
 if (!state.online || pendingTask?.status === 'saving') throw new Error('network');
 const operation = {id: original?.data.id ?? pendingTask?.operation.id ?? crypto.randomUUID(), time: new Date().toISOString(), imageVersion: crypto.randomUUID()};
 const task = {token: pendingTask?.token ?? crypto.randomUUID(), draft: structuredClone(draft), original: original ? structuredClone(original) : null, operation, status: 'waiting'};
 await storePending(ownerKey(state.session), task); // Durable before leaving the editor.
 pendingTask = task; state.dirty = false; state.notice = '';
 navigate('recipe/' + operation.id); setTimeout(() => void runPending(), 0);
}
async function runPending() {
 if (!pendingTask || uploading || !state.session) return;
 if (syncing) await syncing;
 try { await withOwnerLock(ownerKey(state.session), async () => { await checkPending(); await runPendingLocked(); }); }
 catch (error) { state.notice = errorText(error); refreshShell(); }
}
const taskIdentity = task => task ? task.token + ':' + task.operation.time : '';
async function checkPending() {
 const stored = await readPending(ownerKey(state.session));
 if ((stored?.token ?? null) !== (pendingTask?.token ?? null) || (stored?.operation.time ?? null) !== (pendingTask?.operation.time ?? null)) {
  pendingTask = stored; refreshShell(); throw new Error('pendingElsewhere');
 }
 pendingTask = stored;
 if (pendingTask?.status === 'saving') pendingTask.status = 'failed';
}
async function runPendingLocked() {
 if (!pendingTask || pendingTask.status === 'saving' || pendingTask.error === 'conflict' || !state.online) return;
 const task = pendingTask, epoch = state.epoch, owner = ownerKey(state.session), repo = repository;
 uploading = true; task.status = 'saving'; task.error = ''; refreshShell();
 try {
  await storePending(owner, task);
  if (epoch !== state.epoch) return;
  const {record, warning} = await repo.save(task.draft, task.original, task.operation);
  if (epoch !== state.epoch || task !== pendingTask) return;
  state.records = [...state.records.filter(row => row.data.id !== record.data.id), record];
  await deletePending(owner); pendingTask = null;
  state.notice = warning ? t(warning) : t('saved');
  setTimeout(() => void afterMutation(warning), 0);
 } catch (error) {
  if (epoch !== state.epoch || task !== pendingTask) return;
  task.status = 'failed'; task.error = error.message;
  try { await storePending(owner, task); } catch { state.notice = t('storage'); }
  await failure(error);
 } finally {
  uploading = false; refreshShell(); if (resumeNeeded) scheduleResume();
  if (epoch === state.epoch && !state.dirty && !state.busy && ['home', 'recipe'].includes(route().name)) void render();
 }
}
async function discardTask() {
 if (!pendingTask || pendingTask.status === 'saving' || !await confirmDialog(t('discardPending'))) return;
 await withOwnerLock(ownerKey(state.session), async () => { await checkPending(); await deletePending(ownerKey(state.session)); pendingTask = null; state.dirty = false; state.notice = ''; });
 navigate('home'); await render();
}
async function reloadConflict() {
 if (syncing) await syncing;
 return withOwnerLock(ownerKey(state.session), async () => { await checkPending(); await reloadConflictLocked(); });
}
async function reloadConflictLocked() {
 if (!pendingTask || pendingTask.error !== 'conflict' || !state.online) return;
 const task = pendingTask, repo = repository, epoch = state.epoch, owner = ownerKey(state.session);
 // Fetch first: a failed refresh must leave a recoverable, explicitly blocked task.
 const records = await repo.sync();
 if (epoch !== state.epoch || task !== pendingTask) return;
 await deletePending(owner);
 pendingTask = null; state.records = records; state.dirty = false; state.notice = '';
 const target = records.some(row => row.data.id === task.operation.id) ? 'recipe/' + task.operation.id : 'home';
 history.replaceState(null, '', '#/' + target); await render();
}
function releaseScreen() {
 screen?.dispose?.(); observer?.disconnect(); imageURLs.forEach(url => URL.revokeObjectURL(url)); imageURLs = [];
}
async function mountPhotos(records, token) {
 const lookup = new Map(records.map(row => [row.data.id, row.data]));
 const loader = async node => {
  const data = lookup.get(node.dataset.image); if (!data || !repository) return;
  try {
   const blob = pendingTask?.operation.id === data.id && pendingTask.draft.photo ? pendingTask.draft.photo.blob : await repository.photo(data, state.online);
   if (!blob || token !== generation || !node.isConnected) return;
   const url = URL.createObjectURL(blob); imageURLs.push(url);
   const image = element('img', null, 'recipe-image'); image.src = url; image.alt = data.title; image.loading = 'lazy'; node.replaceChildren(image);
  } catch { /* A photo that is not cached remains a placeholder. */ }
 };
 if ('IntersectionObserver' in window) {
  observer = new IntersectionObserver(entries => { for (const entry of entries) if (entry.isIntersecting) { observer.unobserve(entry.target); void loader(entry.target); } });
  content.querySelectorAll('[data-image]').forEach(node => observer.observe(node));
 } else content.querySelectorAll('[data-image]').forEach(node => void loader(node));
}
async function render() {
 const token = ++generation; let current = route();
 const fallback = !state.activated ? 'access' : !state.session ? 'login' : 'home';
 if (!state.activated || (!state.session && current.name !== 'login') || current.name === 'unknown'
  || (state.session && ['login', 'access'].includes(current.name)) || (current.name === 'admin' && state.session?.username !== config.ADMIN_USERNAME)) {
  history.replaceState(null, '', '#/' + fallback); current = {name: fallback};
 }
 lastHash = location.hash; releaseScreen(); screen = null; content.replaceChildren(element('p', t('loading'))); refreshShell();
 let next, displayed = visibleRecords(), photoRecord;
 try {
  if (current.name === 'access') next = accessScreen({onActivate: async code => {
   setBusy(true);
   try { config = await loadConfig(); client = await activate(code, config); state.activated = state.online = true; state.notice = ''; navigate('login'); }
   finally { setBusy(false); }
  }});
  else if (current.name === 'login') next = authScreen({offline: !state.online, onSubmit: async (creating, username, password, confirmation) => {
   if (!state.online) throw new Error('network'); setBusy(true);
   try {
    client ??= await restoreAccess(await savedCode(), config);
    const session = creating ? await register(client, config, username, password, confirmation) : await login(client, username, password);
    setSession(session); state.session = session; state.epoch++; makeRepository(); state.notice = '';
    state.records = await listCached(ownerKey(session));
    void refreshRecords().then(() => { if (!state.dirty && !state.busy && route().name === 'home') void render(); });
    navigate('home');
   } catch (error) { await failure(error); throw error; }
   finally { setBusy(false); }
  }});
  else if (current.name === 'home') next = homeScreen({records: visibleRecords(), online: state.online && !pendingTask, onAdd: () => navigate('new'), onOpen: id => navigate('recipe/' + id)});
  else if (current.name === 'admin') {
   if (!state.online) throw new Error('network');
   const {data} = await verifySession(client, state.session);
   next = adminScreen({users: data.users, admin: config.ADMIN_USERNAME, max: config.MAX_USERS, onBack: () => navigate('home'), onDelete: async target => {
    if (!await confirmDialog(t('confirmUserDelete'))) return;
    setBusy(true);
    try { await deleteUser(client, state.session, config.ADMIN_USERNAME, target); state.notice = t('userDeleted'); await render(); }
    catch (error) { await failure(error); throw error; }
    finally { setBusy(false); }
   }});
  } else {
   let original = null;
   if (current.name !== 'new') {
    original = visibleRecords().find(row => row.data.id === current.id);
    if (!original && state.online) {
     try {
      original = await repository.get(current.id);
      state.records = [...state.records.filter(row => row.data.id !== current.id), original];
      await replaceCached(ownerKey(state.session), state.records);
     } catch (error) {
      if (!['network', 'api'].includes(error.message)) throw error;
      await failure(error);
      original = state.records.find(row => row.data.id === current.id);
     }
    }
    if (!original) throw new Error('missing'); displayed = [original];
   }
   if (current.name === 'recipe') next = recipeView({data: original.data, online: state.online && !pendingTask, onBack: () => navigate('home'), onEdit: () => navigate('edit/' + current.id), onDelete: () => void perform(async () => {
    if (!await confirmDialog(t('confirmDelete'))) return;
    const warning = await withOwnerLock(ownerKey(state.session), async () => { if (await readPending(ownerKey(state.session))) throw new Error('pendingElsewhere'); return repository.remove(original); }); state.records = state.records.filter(row => row.data.id !== original.data.id); await afterMutation(warning); if (!warning) state.notice = t('deleted'); navigate('home');
   })});
   else {
    if (!state.online) { history.replaceState(null, '', '#/home'); return render(); }
    if (pendingTask?.error === 'conflict') { history.replaceState(null, '', '#/recipe/' + pendingTask.operation.id); return render(); }
    const recovering = Boolean(pendingTask && pendingTask.status !== 'saving' && pendingTask.operation.id === current.id);
    if (pendingTask && !recovering) { history.replaceState(null, '', '#/home'); return render(); }
    const editorTask = taskIdentity(pendingTask);
    const draft = recovering ? structuredClone(pendingTask.draft) : original ? {...original.data} : blankRecipe();
    if (recovering) original = pendingTask.original;
    let imageURL;
    if (draft.photo) { imageURL = URL.createObjectURL(draft.photo.blob); imageURLs.push(imageURL); }
    else if (original?.data.imageVersion && draft.photo !== null) photoRecord = original.data;
    next = recipeEdit({draft, isNew: !original, online: state.online, imageURL, initialError: recovering ? pendingTask.error : '',
     onBusy: setBusy, onDirty: () => { state.dirty = true; }, onPhoto: editPhoto,
     onCancel: () => navigate(original ? 'recipe/' + current.id : 'home'),
     onReload: () => void perform(reloadConflict),
     onSave: async draft => {
      try { await queueSave(draft, original, editorTask); }
      catch (error) { await failure(error); throw error; }
     }
    });
   }
  }
 } catch (error) {
  await failure(error); next = element('section', null, 'panel stack'); next.append(element('p', errorText(error), 'error'), button(t('back'), () => navigate('home')));
 }
 if (token !== generation) { next?.dispose?.(); return; }
 screen = next; content.replaceChildren(screen); refreshShell(); void mountPhotos(displayed, token);
 if (photoRecord) {
  void repository.photo(photoRecord, state.online).then(blob => {
   if (!blob || token !== generation || !next.isConnected) return;
   const url = URL.createObjectURL(blob); imageURLs.push(url); next.setPhoto?.(url);
  }).catch(() => {});
 }
}
let resumeTimer, resuming = null, resumeNeeded = false;
const editing = () => ['new', 'edit'].includes(route().name);
function scheduleResume() {
 clearTimeout(resumeTimer); resumeTimer = setTimeout(() => void resumeApp(), 150);
}
async function resumeApp() {
 if (resuming) return resuming;
 if (!state.session || !repository || document.visibilityState === 'hidden') return;
 if (state.busy || uploading) { resumeNeeded = true; return; }
 resumeNeeded = false;
 const epoch = state.epoch, hash = location.hash;
 resuming = (async () => {
  try {
   await withOwnerLock(ownerKey(state.session), async () => {
    pendingTask = await readPending(ownerKey(state.session));
    if (pendingTask?.status === 'saving') { pendingTask.status = 'failed'; await storePending(ownerKey(state.session), pendingTask); }
   });
   await connect(false);
   if (epoch === state.epoch && hash === location.hash && !editing() && !state.dirty && !state.busy) {
    if (route().name === 'recipe' && !visibleRecords().some(row => row.data.id === route().id)) history.replaceState(null, '', '#/home');
    await render();
   }
  } catch (error) { if (error.message !== 'pendingElsewhere') await failure(error); }
  finally { refreshShell(); }
 })().finally(() => { resuming = null; });
 return resuming;
}
window.addEventListener('hashchange', async () => {
 if (routing || state.busy) { history.replaceState(null, '', lastHash || '#/home'); return; }
 routing = true;
 try {
  if (state.dirty && !await confirmDialog(t('discard'))) { history.replaceState(null, '', lastHash); return; }
  state.dirty = false; await render();
 } finally { routing = false; }
});
window.addEventListener('beforeunload', event => { if (state.dirty || state.busy || pendingTask) { event.preventDefault(); event.returnValue = ''; } });
window.addEventListener('offline', () => { state.online = false; refreshShell(); if (!editing() && !state.dirty && !state.busy) void render(); });
window.addEventListener('online', scheduleResume);
window.addEventListener('focus', scheduleResume);
window.addEventListener('pageshow', scheduleResume);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleResume(); });
window.addEventListener('storage', event => { if (event.key?.endsWith(':session') && currentSession()?.accountId !== state.session?.accountId) location.reload(); });
async function updateApp() {
 if (pendingTask) { state.notice = t('pendingLeave'); refreshShell(); return; }
 if (state.busy || (state.dirty && !await confirmDialog(t('discard')))) return;
 state.dirty = false; waitingWorker?.postMessage({type: 'ACTIVATE'});
}
async function setupWorker() {
 if (!('serviceWorker' in navigator)) return;
 try {
  const registration = await navigator.serviceWorker.register('./sw.js', {scope: './', updateViaCache: 'none'});
  const ready = () => { waitingWorker = registration.waiting; refreshShell(); };
  if (registration.waiting) ready();
  registration.addEventListener('updatefound', () => { const worker = registration.installing; worker?.addEventListener('statechange', () => { if (worker.state === 'installed' && navigator.serviceWorker.controller) ready(); }); });
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (waitingWorker && !reloading) { reloading = true; location.reload(); } });
  void registration.update().catch(() => {});
 } catch { /* App remains usable online if worker installation is unavailable. */ }
}
async function boot() {
 content.replaceChildren(element('p', t('loading')));
 try {
  config = await loadConfig();
  const code = incoming ?? await savedCode(); const fromLink = incoming !== null; incoming = null;
  if (code) {
   client = fromLink ? await activate(code, config) : await restoreAccess(code, config); state.activated = true;
   state.session = currentSession(); makeRepository();
   if (state.session) { state.records = await listCached(ownerKey(state.session)); pendingTask = await readPending(ownerKey(state.session)); if (pendingTask) pendingTask.status = 'failed'; }
  }
  if (state.session) {
   await render(); await setupWorker();
   void connect(false).then(() => { if (!editing() && !state.dirty && !state.busy) void render(); });
  } else { await connect(false); await render(); await setupWorker(); }
 } catch (error) {
  incoming = null; await failure(error);
  if (config) await render();
  else content.replaceChildren(element('h1', t('title')), element('p', errorText(error), 'error'), button(t('retry'), () => location.reload()));
 }
}
void boot();
