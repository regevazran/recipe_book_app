// Plaintext credentials exist only inside this instance and are never persisted.
export class Dropbox {
 #refreshToken; #token = null; #expires = 0; #pending = null; #generation = 0;
 constructor(appKey, refreshToken) { this.appKey = appKey; this.#refreshToken = refreshToken; }
 clear() { this.#generation++; this.#refreshToken = null; this.#token = null; this.#expires = 0; }
 async accessToken() {
  if (!this.#refreshToken) throw new Error('revoked');
  if (this.#token && Date.now() < this.#expires - 60000) return this.#token;
  if (!this.#pending) {
   const generation = this.#generation;
   this.#pending = (async () => {
    const response = await tokenFetch('https://api.dropboxapi.com/oauth2/token', {
     method: 'POST', body: new URLSearchParams({grant_type: 'refresh_token', refresh_token: this.#refreshToken, client_id: this.appKey})
    });
    if (response.status === 429) throw rateLimitError(response);
    if (!response.ok) throw new Error(response.status === 400 || response.status === 401 ? 'revoked' : 'api');
    const data = await response.json();
    if (generation !== this.#generation || !data.access_token || !(Number(data.expires_in) > 0)) throw new Error('revoked');
    this.#token = data.access_token; this.#expires = Date.now() + Number(data.expires_in) * 1000;
    return this.#token;
   })().finally(() => { this.#pending = null; });
  }
  return this.#pending;
 }
 async request(endpoint, args, {content = false, body} = {}) {
  let refreshed = false, rateRetried = false;
  for (;;) {
   const token = await this.accessToken();
   const headers = {Authorization: 'Bearer ' + token};
   if (content) headers['Dropbox-API-Arg'] = JSON.stringify(args).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
   else headers['Content-Type'] = 'application/json';
   if (body !== undefined) headers['Content-Type'] = 'application/octet-stream';
   const response = await safeFetch('https://' + (content ? 'content' : 'api') + '.dropboxapi.com/2/' + endpoint,
    {method: 'POST', headers, body: content ? body : JSON.stringify(args)});
   if (response.status === 401 && !refreshed) {
    // Do not invalidate a newer token refreshed by a concurrent request.
    if (this.#token === token) { this.#token = null; this.#expires = 0; }
    refreshed = true; continue;
   }
   if (response.status === 429 && !rateRetried) { await waitForRetry(response); rateRetried = true; continue; }
   if (!response.ok) {
    if (response.status === 429) throw rateLimitError(response);
    let code = response.status === 401 ? 'revoked' : response.status === 429 ? 'rateLimited' : response.status === 507 ? 'cloudStorage' : 'api';
    if (response.status === 409) {
     const payload = await response.json().catch(() => ({}));
     const tags = [];
     function collect(value) { if (!value || typeof value !== 'object') return; if (value['.tag']) tags.push(value['.tag']); for (const v of Object.values(value)) collect(v); }
     collect(payload.error);
     if (tags.includes('not_found')) code = 'missing';
     else if (tags.includes('insufficient_space')) code = 'cloudStorage';
     else if (tags.includes('conflict') || tags.includes('incorrect_rev')) code = 'conflict';
    }
    throw new Error(code);
   }
   return response;
  }
 }
 async check() { await this.request('files/list_folder', {path: '', limit: 1}); }
 async downloadJSON(path) {
  const response = await this.request('files/download', {path}, {content: true});
  try {
   const metadata = JSON.parse(response.headers.get('Dropbox-API-Result'));
   if (!metadata?.rev) throw new Error();
   return {data: await response.json(), rev: metadata.rev};
  } catch { throw new Error('schema'); }
 }
 async uploadJSON(path, data, rev) {
  const response = await this.request('files/upload', {path, mode: rev ? {'.tag': 'update', update: rev} : 'add', autorename: false, strict_conflict: true}, {content: true, body: new Blob([JSON.stringify(data)], {type: 'application/json'})});
  return response.json();
 }
 async list(path) {
  let response = await this.request('files/list_folder', {path}); let result = await response.json(); const entries = [...result.entries];
  while (result.has_more) { response = await this.request('files/list_folder/continue', {cursor: result.cursor}); result = await response.json(); entries.push(...result.entries); }
  return entries;
 }
 async remove(path, rev) { await this.request('files/delete_v2', rev ? {path, parent_rev: rev} : {path}); }
 async probe() {
  const path = '/_connection-tests/' + crypto.randomUUID() + '.txt';
  const payload = 'Recipe Book connection test ' + crypto.randomUUID();
  let created = false;
  try {
   await this.request('files/upload', {path, mode: 'add', autorename: false, strict_conflict: true}, {content: true, body: new Blob([payload])});
   created = true;
   const result = await this.request('files/download', {path}, {content: true});
   if (await result.text() !== payload) throw new Error('probeFailed');
  } catch { throw new Error('probeFailed'); }
  finally {
   if (created) {
    try { await this.request('files/delete_v2', {path}); } catch { throw new Error('probeFailed'); }
   }
  }
 }
}
function retryDelay(response) {
 const value = response.headers.get('Retry-After');
 const seconds = Number(value);
 const delay = value === null ? 1000 : Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : Math.max(0, Date.parse(value) - Date.now());
 return Number.isFinite(delay) ? delay : 1000;
}
function rateLimitError(response) { return Object.assign(new Error('rateLimited'), {retryAfterMs: retryDelay(response)}); }
async function waitForRetry(response) {
 const delay = retryDelay(response);
 if (delay > 30000) throw rateLimitError(response);
 await new Promise(resolve => setTimeout(resolve, delay));
}
export async function safeFetch(url, options) {
 const controller = new AbortController();
 const timeout = setTimeout(() => controller.abort(), 30000);
 try { return await fetch(url, {...options, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal}); }
 catch { throw new Error('network'); }
 finally { clearTimeout(timeout); }
}
export async function tokenFetch(url, options) {
 let response = await safeFetch(url, options);
 if (response.status === 429) { await waitForRetry(response); response = await safeFetch(url, options); }
 return response;
}
