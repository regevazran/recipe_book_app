import {encode, seal, validateConfig} from '../js/data/envelope.js';
import {tokenFetch, Dropbox} from '../js/data/dropbox.js';
import {element, field} from '../js/ui/dom.js';
import {t} from '../js/i18n/index.js';
const root = document.getElementById('app');
const callback = 'http://localhost:8000/tools/get-refresh-token.html';
const storageKey = 'recipe-book:pkce-setup';
const query = new URLSearchParams(location.search);
history.replaceState(null, '', location.pathname);
root.append(element('h1', t('setup')));
const status = element('p'); status.setAttribute('role', 'status');
async function start() {
 if (location.origin + location.pathname !== callback) { root.append(element('p', t('localOnly'))); return; }
 const form = element('form', null, 'stack');
 const app = field(t('appKey')); app.input.required = true; app.input.pattern = '[a-zA-Z0-9]+';
 const admin = field(t('admin'), {value: 'regev'}); admin.input.required = true; admin.input.pattern = '[a-z0-9_-]{3,24}';
 const base = field(t('baseUrl'), {type: 'url', value: 'https://regevazran.github.io/recipe_book_app/'}); base.input.required = true;
 const submit = element('button', t('authorize'), 'button button-primary'); submit.type = 'submit';
 form.append(app.label, admin.label, base.label, submit);
 root.append(element('p', t('setupHelp')), form, status);
 form.addEventListener('submit', async event => {
  event.preventDefault(); submit.disabled = true;
  try {
   const baseUrl = new URL(base.input.value);
   if (baseUrl.protocol !== 'https:' || baseUrl.search || baseUrl.hash || baseUrl.username || baseUrl.password) throw new Error();
   if (!baseUrl.pathname.endsWith('/')) baseUrl.pathname += '/';
   const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
   const state = encode(crypto.getRandomValues(new Uint8Array(32)));
   const challenge = encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
   sessionStorage.setItem(storageKey, JSON.stringify({verifier, state, appKey: app.input.value, admin: admin.input.value, baseUrl: baseUrl.href, time: Date.now()}));
   const url = new URL('https://www.dropbox.com/oauth2/authorize');
   url.search = new URLSearchParams({client_id: app.input.value, response_type: 'code', redirect_uri: callback, token_access_type: 'offline', code_challenge_method: 'S256', code_challenge: challenge, state});
   location.assign(url);
  } catch { status.textContent = t('setupFailed'); submit.disabled = false; }
 });
 if (!query.has('code') && !query.has('error')) return;
 submit.disabled = true; status.textContent = t('working');
 const saved = sessionStorage.getItem(storageKey); sessionStorage.removeItem(storageKey);
 try {
  const pending = JSON.parse(saved);
  if (!pending || query.has('error') || query.get('state') !== pending.state || Date.now() - pending.time > 600000) throw new Error();
  const response = await tokenFetch('https://api.dropboxapi.com/oauth2/token', {method: 'POST', body: new URLSearchParams({grant_type: 'authorization_code', code: query.get('code'), redirect_uri: callback, client_id: pending.appKey, code_verifier: pending.verifier})});
  query.delete('code'); pending.verifier = null;
  if (!response.ok) throw new Error();
  const data = await response.json(); if (!data.refresh_token) throw new Error();
  const client = new Dropbox(pending.appKey, data.refresh_token);
  try { await client.check(); } finally { client.clear(); }
  const sealed = await seal(data.refresh_token); data.refresh_token = null; data.access_token = null;
  const config = validateConfig({DROPBOX_APP_KEY: pending.appKey, DROPBOX_TOKEN_ENVELOPE: sealed.envelope, ADMIN_USERNAME: pending.admin, MAX_USERS: 20, PBKDF2_ITERATIONS: 200000});
  const blob = new Blob(['window.CONFIG = ' + JSON.stringify(config, null, 2) + ';\n'], {type: 'text/javascript'});
  const url = URL.createObjectURL(blob);
  const download = element('a', t('download')); download.href = url; download.download = 'config.js';
  window.addEventListener('pagehide', () => URL.revokeObjectURL(url), {once: true});
  root.append(download, field(t('privateCode'), {value: sealed.code, readOnly: true}).label,
   field(t('privateLink'), {value: pending.baseUrl + '#access=' + sealed.code, readOnly: true}).label);
  form.hidden = true; status.textContent = t('setupDone');
 } catch { query.delete('code'); status.textContent = t('setupFailed'); submit.disabled = false; }
}
void start();
