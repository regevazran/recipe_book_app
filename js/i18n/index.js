import he from './he.js';
export function t(key, params = {}) { return (he[key] ?? he.api).replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? '')); }
export function errorText(error) { return t(Object.hasOwn(he, error?.message) ? error.message : 'api'); }
