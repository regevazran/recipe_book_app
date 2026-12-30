import {editTagsDialog} from './ui/components/tags.js';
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
const heading = element('div'), messages = element('div'), content = element('div'), remoteMessage = element('aside'); root.replaceChildren(heading, messages, content, remoteMessage);
remoteMessage.className = 'remote-update'; remoteMessage.setAttribute('aria-live', 'polite');
// Leave room to scroll the last controls above the fixed notice, including after rotation.
new ResizeObserver(() => {
 const height = remoteMessage.getBoundingClientRect().height;
 const padding = height ? `calc(${height}px + 2 * var(--space-medium) + env(safe-area-inset-bottom))` : '';
 if (content.style.paddingBottom !== padding) content.style.paddingBottom = padding;
}).observe(remoteMessage);
let displayedRecipe = null, remoteMessageKey = '', pollTimer, pollDelay = 30000, pollNotBefore = 0, quietRunning = false;
let config, client, repository, screen, generation = 0, imageURLs = [], observer, waitingWorker;
let pendingTask = null, syncing = null, uploading = false;
let lastHash = location.hash, routing = false, connecting, homeQuery = '';
let homeFilters = {favorite: false, tags: []};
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
 screen?.setOnline?.(state.online && !state.busy && (!pendingTask || editing()));
 refreshRemoteMessage(); schedulePoll();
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
 pendingTask = null; displayedRecipe = null; pollDelay = 30000; pollNotBefore = 0; homeQuery = ''; homeFilters = {favorite: false, tags: []};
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
   if (repository) await repository.tags.cached();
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
async function toggleFavorite(id, snapshot) {
 if (!state.online || pendingTask || state.busy) return;
 await perform(async () => {
  const original = snapshot ?? state.records.find(row => row.data.id === id);
  if (!original) throw new Error('missing');
  await queueSave({...original.data, favorite: !original.data.favorite}, original, '', true);
 });
}
async function manageTags() {
 if (!state.online || pendingTask || state.busy) return;
 await perform(async () => {
  const repo = repository, owner = ownerKey(state.session);
  const original = await withOwnerLock(owner, async () => {
   if (await readPending(owner)) throw new Error('pendingElsewhere');
   return repo.tags.fetch();
  });
  await editTagsDialog(original.data.tags, async tags => {
   try {
    const warning = await withOwnerLock(owner, async () => {
     if (await readPending(owner)) throw new Error('pendingElsewhere');
     return repo.tags.save(tags, original);
    });
    state.notice = t(warning ?? 'tagsSaved'); screen?.setTags?.(repo.tags.record.data.tags);
   } catch (error) { await failure(error); throw error; }
  });
 });
}
async function queueSave(draft, original, expected, stay = false) {
 if (syncing) await syncing;
 return withOwnerLock(ownerKey(state.session), async () => {
  await checkPending();
  if (taskIdentity(pendingTask) !== expected) throw new Error('pendingElsewhere');
  await queueSaveLocked(draft, original, stay);
 });
}
async function queueSaveLocked(draft, original, stay) {
 if (pendingTask?.error === 'conflict') throw new Error('conflict');
 if (!state.online || pendingTask?.status === 'saving') throw new Error('network');
 const operation = {id: original?.data.id ?? pendingTask?.operation.id ?? crypto.randomUUID(), time: new Date().toISOString(), imageVersion: crypto.randomUUID()};
 const task = {token: pendingTask?.token ?? crypto.randomUUID(), draft: structuredClone(draft), original: original ? structuredClone(original) : null, operation, status: 'waiting'};
 await storePending(ownerKey(state.session), task); // Durable before leaving the editor.
 pendingTask = task; state.dirty = false; state.notice = '';
 if (!stay) navigate('recipe/' + operation.id); setTimeout(() => void runPending(), 0);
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
 observer?.disconnect();
 const lookup = new Map(records.map(row => [row.data.id, row.data]));
 const loader = async node => {
  const data = lookup.get(node.dataset.image); if (!data || !repository || node.dataset.loadingPhoto) return;
  node.dataset.loadingPhoto = 'true';
  try {
   const blob = pendingTask?.operation.id === data.id && pendingTask.draft.photo ? pendingTask.draft.photo.blob : await repository.photo(data, state.online);
   if (!blob || token !== generation || !node.isConnected) return;
   const url = URL.createObjectURL(blob); imageURLs.push(url);
   const image = element('img', null, 'recipe-image'); image.src = url; image.alt = data.title; image.loading = 'lazy'; node.replaceChildren(image);
  } catch { /* A photo that is not cached remains a placeholder. */ }
  finally { delete node.dataset.loadingPhoto; }
 };
 if ('IntersectionObserver' in window) {
  observer = new IntersectionObserver(entries => { for (const entry of entries) if (entry.isIntersecting) { observer.unobserve(entry.target); void loader(entry.target); } });
  content.querySelectorAll('[data-image]:not(:has(img))').forEach(node => observer.observe(node));
 } else content.querySelectorAll('[data-image]:not(:has(img))').forEach(node => void loader(node));
}
async function render() {
 const token = ++generation; let current = route();
 const fallback = !state.activated ? 'access' : !state.session ? 'login' : 'home';
 if (!state.activated || (!state.session && current.name !== 'login') || current.name === 'unknown'
  || (state.session && ['login', 'access'].includes(current.name)) || (current.name === 'admin' && state.session?.username !== config.ADMIN_USERNAME)) {
  history.replaceState(null, '', '#/' + fallback); current = {name: fallback};
 }
 lastHash = location.hash; releaseScreen(); screen = null; displayedRecipe = null; content.replaceChildren(element('p', t('loading'))); refreshShell();
 let next, displayed = visibleRecords(), photoRecord, recipeSnapshot = null;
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
    state.records = await listCached(ownerKey(session)); await repository.tags.cached();
    void refreshRecords().then(() => { if (!state.dirty && !state.busy && route().name === 'home') void render(); });
    navigate('home');
   } catch (error) { await failure(error); throw error; }
   finally { setBusy(false); }
  }});
  else if (current.name === 'home') next = homeScreen({tags: repository.tags.record.data.tags, filters: homeFilters, onFilters: value => { homeFilters = value; }, onFavorite: id => void toggleFavorite(id), onEditTags: () => void manageTags(), records: visibleRecords(), online: state.online && !pendingTask, query: homeQuery, onSearch: value => { homeQuery = value; }, onAdd: () => navigate('new'), onOpen: id => navigate('recipe/' + id)});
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
    if (!original) throw new Error('missing'); displayed = [original]; recipeSnapshot = {id: current.id, rev: original.rev};
   }
   if (current.name === 'recipe') next = recipeView({tags: repository.tags.record.data.tags, onFavorite: () => void toggleFavorite(current.id, original), data: original.data, online: state.online && !pendingTask, onBack: () => navigate('home'), onEdit: () => navigate('edit/' + current.id), onDelete: () => void perform(async () => {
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
    next = recipeEdit({tags: repository.tags.record.data.tags, draft, isNew: !original, online: state.online, imageURL, initialError: recovering ? pendingTask.error : '',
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
 screen = next; displayedRecipe = recipeSnapshot; content.replaceChildren(screen); refreshShell(); void mountPhotos(displayed, token);
 if (photoRecord) {
  void repository.photo(photoRecord, state.online).then(blob => {
   if (!blob || token !== generation || !next.isConnected) return;
   const url = URL.createObjectURL(blob); imageURLs.push(url); next.setPhoto?.(url);
  }).catch(() => {});
 }
}
function remoteChange() {
 const current = route();
 if (!state.session || !displayedRecipe || !['recipe', 'edit'].includes(current.name) || current.id !== displayedRecipe.id || pendingTask) return null;
 const fresh = state.records.find(row => row.data.id === current.id);
 return fresh?.rev === displayedRecipe.rev ? null : {id: current.id, deleted: !fresh};
}
function refreshRemoteMessage() {
 const change = remoteChange(), key = change ? `${generation}:${change.id}:${change.deleted}` : '';
 if (key !== remoteMessageKey) {
  remoteMessageKey = key; remoteMessage.replaceChildren();
  if (change) {
   const box = element('div', null, 'banner toolbar');
   box.append(element('span', t(change.deleted ? 'remoteDeleted' : 'remoteChanged')),
    button(t(change.deleted ? 'backToRecipes' : 'refreshRecipe'), () => void perform(reloadRemoteRecipe)));
   remoteMessage.append(box);
  }
 }
 const action = remoteMessage.querySelector('button');
 if (action && action.disabled !== (state.busy || !state.online)) action.disabled = state.busy || !state.online;
}
async function reloadRemoteRecipe() {
 const change = remoteChange(); if (!change || !state.online) return;
 if (state.dirty && !await confirmDialog(t('discardForRefresh'))) return;
 const epoch = state.epoch, token = generation, repo = repository, owner = ownerKey(state.session);
 await withOwnerLock(owner, async () => {
  // Fetch before discarding a draft. Another tab's pending save must stay untouched.
  if (await readPending(owner)) throw new Error('pendingElsewhere');
  const records = await repo.sync();
  if (epoch !== state.epoch || token !== generation) return;
  state.records = records; state.dirty = false; state.notice = '';
  history.replaceState(null, '', '#/' + (records.some(row => row.data.id === change.id) ? 'recipe/' + change.id : 'home'));
  await render();
 });
}
function schedulePoll() {
 if (!state.session || !state.online || !navigator.onLine || document.visibilityState === 'hidden') {
  clearTimeout(pollTimer); pollTimer = null; return;
 }
 if (pollTimer || quietRunning) return;
 pollTimer = setTimeout(async () => { pollTimer = null; await quietSync(); schedulePoll(); }, Math.min(2147483647, Math.max(pollDelay, pollNotBefore - Date.now())));
}
async function quietSync() {
 if (syncing || connecting || quietRunning || state.busy || uploading || pendingTask || !state.session || !repository
  || !state.online || !navigator.onLine || document.visibilityState === 'hidden' || Date.now() < pollNotBefore) return;
 const epoch = state.epoch, repo = repository, session = state.session, activeClient = client;
 quietRunning = true; clearTimeout(pollTimer); pollTimer = null;
 syncing = withOwnerLock(ownerKey(session), async () => {
  if (await readPending(ownerKey(session))) return;
  await verifySession(activeClient, session);
  const records = await repo.sync();
  if (epoch !== state.epoch) return;
  state.records = records; pollDelay = 30000; pollNotBefore = 0;
  if (document.visibilityState !== 'hidden' && !state.busy) {
   if (route().name === 'home') screen?.setTags?.(repo.tags.record.data.tags);
   if (route().name === 'home' && screen?.updateRecords?.(records)) void mountPhotos(records, generation);
   refreshRemoteMessage();
  }
 }).catch(async error => {
  if (epoch !== state.epoch) return;
  if (['invalid', 'revoked', 'sessionExpired'].includes(error.message)) await failure(error);
  else if (error.message !== 'pendingElsewhere') {
   pollDelay = Math.min(pollDelay * 2, 300000);
   if (error.retryAfterMs) pollNotBefore = Date.now() + error.retryAfterMs;
  }
 }).finally(() => { syncing = null; quietRunning = false; schedulePoll(); });
 return syncing;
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
 if (state.online && !pendingTask) { await quietSync(); return; }
 const epoch = state.epoch, hash = location.hash;
 resuming = (async () => {
  try {
   await withOwnerLock(ownerKey(state.session), async () => {
    pendingTask = await readPending(ownerKey(state.session));
    if (pendingTask?.status === 'saving') { pendingTask.status = 'failed'; await storePending(ownerKey(state.session), pendingTask); }
   });
   await connect(false);
   if (epoch === state.epoch && hash === location.hash && !editing() && !state.dirty && !state.busy) {
    if (displayedRecipe && !pendingTask) refreshRemoteMessage();
    else if (route().name === 'home' && screen?.updateRecords) {
     screen.setTags?.(repository.tags.record.data.tags);
     if (screen.updateRecords(visibleRecords())) void mountPhotos(visibleRecords(), generation);
    } else await render();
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
window.addEventListener('offline', () => { state.online = false; refreshShell(); });
window.addEventListener('online', scheduleResume);
window.addEventListener('focus', scheduleResume);
window.addEventListener('pageshow', scheduleResume);
document.addEventListener('visibilitychange', () => { schedulePoll(); if (document.visibilityState === 'visible') scheduleResume(); });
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
   if (repository) await repository.tags.cached();
   if (state.session) { state.records = await listCached(ownerKey(state.session)); await repository.tags.cached(); pendingTask = await readPending(ownerKey(state.session)); if (pendingTask) pendingTask.status = 'failed'; }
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
