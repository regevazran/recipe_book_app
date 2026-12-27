import {namespace} from './cache.js';
const sessionKey = namespace + ':session';
export const validUsername = name => typeof name === 'string' && /^[a-z0-9_-]{3,24}$/.test(name);
export const validId = id => typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
export function currentSession() {
 try { const s = JSON.parse(localStorage.getItem(sessionKey)); return validUsername(s?.username) && validId(s?.accountId) ? s : null; }
 catch { return null; }
}
export function setSession(session) {
 try { if (session) localStorage.setItem(sessionKey, JSON.stringify(session)); else localStorage.removeItem(sessionKey); }
 catch { throw new Error('storage'); }
}
const base64 = bytes => btoa(String.fromCharCode(...bytes));
async function passwordHash(password, salt, iterations) {
 const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
 const raw = await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt, iterations}, key, 256);
 return base64(new Uint8Array(raw));
}
function member(users, name) { return Object.hasOwn(users, name) ? users[name] : null; }
export async function readUsers(client) {
 try {
  const record = await client.downloadJSON('/users.json');
  if (record.data.schemaVersion !== 1 || !record.data.users || typeof record.data.users !== 'object' || Array.isArray(record.data.users)) throw new Error('schema');
  return record;
 } catch (error) {
  if (error.message !== 'missing') throw error;
  try { await client.uploadJSON('/users.json', {schemaVersion: 1, users: {}}, null); }
  catch (createError) { if (createError.message !== 'conflict') throw createError; }
  return readUsers(client);
 }
}
export async function verifySession(client, session) {
 const record = await readUsers(client); const profile = member(record.data.users, session.username);
 if (!profile || profile.accountId !== session.accountId) throw new Error('sessionExpired');
 return record;
}
export async function register(client, config, name, password, confirmation) {
 name = name.trim().toLowerCase();
 if (!validUsername(name)) throw new Error('usernameInvalid');
 if (password.length < 8) throw new Error('passwordShort');
 if (password !== confirmation) throw new Error('passwordMismatch');
 const salt = crypto.getRandomValues(new Uint8Array(16));
 const profile = {accountId: crypto.randomUUID(), salt: base64(salt), hash: await passwordHash(password, salt, config.PBKDF2_ITERATIONS), iterations: config.PBKDF2_ITERATIONS, createdAt: new Date().toISOString()};
 for (let attempt = 0; attempt < 3; attempt++) {
  const record = await readUsers(client);
  if (member(record.data.users, name)) throw new Error('usernameTaken');
  if (Object.keys(record.data.users).length >= config.MAX_USERS) throw new Error('userCap');
  const data = {...record.data, users: {...record.data.users, [name]: profile}};
  try { await client.uploadJSON('/users.json', data, record.rev); return {username: name, accountId: profile.accountId}; }
  catch (error) { if (error.message !== 'conflict') throw error; }
 }
 throw new Error('accountConflict');
}
export async function login(client, name, password) {
 name = name.trim().toLowerCase();
 if (!validUsername(name)) throw new Error('usernameInvalid');
 const record = await readUsers(client); const profile = member(record.data.users, name);
 if (!profile) throw new Error('loginFailed');
 if (!validId(profile.accountId) || !Number.isInteger(profile.iterations) || profile.iterations < 1 || profile.iterations > 10000000) throw new Error('schema');
 let salt; try { salt = Uint8Array.from(atob(profile.salt), c => c.charCodeAt(0)); } catch { throw new Error('schema'); }
 if (salt.length !== 16) throw new Error('schema');
 if (await passwordHash(password, salt, profile.iterations) !== profile.hash) throw new Error('loginFailed');
 return {username: name, accountId: profile.accountId};
}
export async function deleteUser(client, session, admin, target) {
 if (session.username !== admin || target.username === admin || !validUsername(target.username)) throw new Error('forbidden');
 const original = await verifySession(client, session);
 const profile = member(original.data.users, target.username);
 if (!profile) return;
 if (profile.accountId !== target.accountId) throw new Error('accountConflict');
 try { await client.remove('/users/' + target.username); } catch (error) { if (error.message !== 'missing') throw new Error('partialUserDelete'); }
 for (let attempt = 0; attempt < 3; attempt++) {
  const record = await verifySession(client, session); const current = member(record.data.users, target.username);
  if (!current) return;
  if (current.accountId !== target.accountId) throw new Error('partialUserDelete');
  const users = {...record.data.users}; delete users[target.username];
  try { await client.uploadJSON('/users.json', {...record.data, users}, record.rev); return; }
  catch (error) { if (error.message !== 'conflict') throw new Error('partialUserDelete'); }
 }
 throw new Error('partialUserDelete');
}
