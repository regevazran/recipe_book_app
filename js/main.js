import {consumeAccessFragment, savedCode, forgetCode, activate, restoreAccess} from './data/access.js';
import {validateConfig} from './data/envelope.js';
import {currentSession, setSession, register, login, verifySession, readUsers, deleteUser} from './data/auth.js';
import {clearCache, listCached, replaceCached, ownerKey} from './data/cache.js';
import {Recipes, blankRecipe} from './data/recipes.js';
import {preparePhoto} from './data/images.js';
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
let lastHash = location.hash, routing = false, connecting;
const configIdentity = value => JSON.stringify([value.DROPBOX_APP_KEY, value.DROPBOX_TOKEN_ENVELOPE]);
function makeRepository() {
 if (!state.session || !client) { repository = null; return; }
 const session = state.session, epoch = state.epoch;
 repository = new Recipes(client, session, () => state.epoch === epoch && state.session?.accountId === session.accountId);
}
function setBusy(value) { state.busy = value; refreshShell(); }
function refreshShell() {
 heading.replaceChildren(header({session: state.session, admin: config?.ADMIN_USERNAME, busy: state.busy,
  onHome: () => navigate('home'), onAdmin: () => navigate('admin'), onLogout: () => void perform(logout), onForget: () => void perform(forget)}));
 messages.replaceChildren(banner({offline: state.activated && !state.online, message: state.notice, busy: state.busy,
  onRetry: () => void perform(async () => { await connect(); if (!state.dirty) await render(); }),
  onUpdate: waitingWorker ? () => void updateApp() : null}));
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
 const previous = state.session; state.epoch++; state.session = null; state.records = []; state.dirty = false;
 client?.clear(); client = null; repository = null; setSession(null);
 await clearCache(all ? null : previous ? ownerKey(previous) : null);
}
async function logout() {
 if (state.dirty && !await confirmDialog(t('discard'))) return;
 await endSession();
 const code = await savedCode(); if (code) client = await restoreAccess(code, config);
 navigate('login');
}
async function forget() {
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
 try { await action(); } catch (error) { await failure(error); state.notice = errorText(error); }
 finally { setBusy(false); }
}
async function connect() {
 if (connecting) return connecting;
 connecting = (async () => {
  state.online = false; refreshShell();
  try {
   const fresh = await loadConfig();
   if (config && configIdentity(config) !== configIdentity(fresh)) {
    config = fresh; state.activated = false; await forgetCode(); await endSession(true); throw new Error('invalid');
   }
   config = fresh;
   const code = await savedCode(); if (!code) return;
   client ??= await restoreAccess(code, config); state.activated = true;
   if (state.session) await verifySession(client, state.session); else await client.check();
   state.online = true; state.notice = ''; makeRepository();
   if (state.session) state.records = await repository.sync();
  } catch (error) { await failure(error); if (!state.notice) state.notice = errorText(error); }
  finally { refreshShell(); }
 })().finally(() => { connecting = null; });
 return connecting;
}
async function afterMutation(warning) {
 state.notice = warning ? t(warning) : t('saved');
 try { state.records = await repository.sync(); }
 catch (error) {
  await failure(error);
  if (state.session) state.records = await listCached(ownerKey(state.session));
  state.notice = warning ? t(warning) : t('cacheWarning');
 }
}
function releaseScreen() {
 screen?.dispose?.(); observer?.disconnect(); imageURLs.forEach(url => URL.revokeObjectURL(url)); imageURLs = [];
}
async function mountPhotos(records, token) {
 const lookup = new Map(records.map(row => [row.data.id, row.data]));
 const loader = async node => {
  const data = lookup.get(node.dataset.image); if (!data || !repository) return;
  try {
   const blob = await repository.photo(data, state.online);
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
 let next, displayed = state.records;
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
    try { state.records = await repository.sync(); } catch (error) { state.records = await listCached(ownerKey(session)); await failure(error); }
    navigate('home');
   } catch (error) { await failure(error); throw error; }
   finally { setBusy(false); }
  }});
  else if (current.name === 'home') next = homeScreen({records: state.records, online: state.online, onAdd: () => navigate('new'), onOpen: id => navigate('recipe/' + id)});
  else if (current.name === 'admin') {
   if (!state.online) throw new Error('network');
   await verifySession(client, state.session); const {data} = await readUsers(client);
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
    if (state.online) {
     try {
      original = await repository.get(current.id);
      state.records = [...state.records.filter(row => row.data.id !== current.id), original];
      await replaceCached(ownerKey(state.session), state.records);
     } catch (error) {
      if (!['network', 'api'].includes(error.message)) throw error;
      await failure(error);
      original = state.records.find(row => row.data.id === current.id);
     }
    } else original = state.records.find(row => row.data.id === current.id);
    if (!original) throw new Error('missing'); displayed = [original];
   }
   if (current.name === 'recipe') next = recipeView({data: original.data, online: state.online, onBack: () => navigate('home'), onEdit: () => navigate('edit/' + current.id), onDelete: () => void perform(async () => {
    if (!await confirmDialog(t('confirmDelete'))) return;
    const warning = await repository.remove(original); await afterMutation(warning); if (!warning) state.notice = t('deleted'); navigate('home');
   })});
   else {
    if (!state.online) { history.replaceState(null, '', '#/home'); return render(); }
    let imageURL;
    if (original?.data.imageVersion) { try { const blob = await repository.photo(original.data, true); if (blob) { imageURL = URL.createObjectURL(blob); imageURLs.push(imageURL); } } catch { /* Keep original photo even if preview unavailable. */ } }
    next = recipeEdit({draft: original ? {...original.data} : blankRecipe(), isNew: !original, online: state.online, imageURL,
     onBusy: setBusy, onDirty: () => { state.dirty = true; }, onPhoto: preparePhoto,
     onCancel: () => navigate(original ? 'recipe/' + current.id : 'home'),
     onReload: async () => { if (!await confirmDialog(t('discard'))) return; state.dirty = false; await render(); },
     onSave: async draft => {
      try { const {record, warning} = await repository.save(draft, original); state.dirty = false; await afterMutation(warning); navigate('recipe/' + record.data.id); }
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
}
window.addEventListener('hashchange', async () => {
 if (routing || state.busy) { history.replaceState(null, '', lastHash || '#/home'); return; }
 routing = true;
 try {
  if (state.dirty && !await confirmDialog(t('discard'))) { history.replaceState(null, '', lastHash); return; }
  state.dirty = false; await render();
 } finally { routing = false; }
});
window.addEventListener('beforeunload', event => { if (state.dirty || state.busy) { event.preventDefault(); event.returnValue = ''; } });
window.addEventListener('offline', () => { state.online = false; refreshShell(); if (!state.dirty && !state.busy) void render(); });
window.addEventListener('online', () => { if (!state.busy) void perform(async () => { await connect(); if (!state.dirty) await render(); }); });
window.addEventListener('storage', event => { if (event.key?.endsWith(':session') && currentSession()?.accountId !== state.session?.accountId) location.reload(); });
async function updateApp() {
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
   if (state.session) state.records = await listCached(ownerKey(state.session));
  }
  await connect(); await render(); await setupWorker();
 } catch (error) {
  incoming = null; await failure(error);
  if (config) await render();
  else content.replaceChildren(element('h1', t('title')), element('p', errorText(error), 'error'), button(t('retry'), () => location.reload()));
 }
}
void boot();
