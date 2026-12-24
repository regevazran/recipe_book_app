export function encode(bytes) {
 return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
export function decode(value) {
 if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('invalid');
 const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
 if (encode(bytes) !== value) throw new Error('invalid');
 return bytes;
}
export function validateConfig(config) {
 try {
  const e = config.DROPBOX_TOKEN_ENVELOPE;
  if (typeof config.DROPBOX_APP_KEY !== 'string' || typeof config.ADMIN_USERNAME !== 'string'
    || Object.keys(e).sort().join(',') !== 'ciphertext,iv,version'
    || Object.keys(config).sort().join(',') !== 'ADMIN_USERNAME,DROPBOX_APP_KEY,DROPBOX_TOKEN_ENVELOPE,MAX_USERS,PBKDF2_ITERATIONS'
    || !/^[a-zA-Z0-9]+$/.test(config.DROPBOX_APP_KEY) || !/^[a-z0-9_-]{3,24}$/.test(config.ADMIN_USERNAME)
    || e.version !== 1 || decode(e.iv).length !== 12 || decode(e.ciphertext).length < 17
    || config.MAX_USERS !== 20 || config.PBKDF2_ITERATIONS !== 200000) throw new Error();
  return config;
 } catch { throw new Error('config'); }
}
export async function seal(token) {
 const raw = crypto.getRandomValues(new Uint8Array(32));
 const iv = crypto.getRandomValues(new Uint8Array(12));
 const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
 const ciphertext = await crypto.subtle.encrypt({name: 'AES-GCM', iv, tagLength: 128}, key, new TextEncoder().encode(token));
 return { code: encode(raw), envelope: {version: 1, iv: encode(iv), ciphertext: encode(new Uint8Array(ciphertext))} };
}
export async function unseal(code, envelope) {
 try {
  const raw = decode(code);
  if (raw.length !== 32 || envelope.version !== 1 || decode(envelope.iv).length !== 12) throw new Error();
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  const clear = await crypto.subtle.decrypt({name: 'AES-GCM', iv: decode(envelope.iv), tagLength: 128}, key, decode(envelope.ciphertext));
  return new TextDecoder('utf-8', {fatal: true}).decode(clear);
 } catch { throw new Error('invalid'); }
}
