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
   if (!response.ok) throw new Error(response.status === 401 ? 'revoked' : 'api');
   return response;
  }
 }
 async check() { await this.request('files/list_folder', {path: '', limit: 1}); }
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
async function waitForRetry(response) {
 const value = response.headers.get('Retry-After');
 const seconds = Number(value);
 const delay = value === null ? 1000 : Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : Math.max(0, Date.parse(value) - Date.now());
 await new Promise(resolve => setTimeout(resolve, Number.isFinite(delay) ? delay : 1000));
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
