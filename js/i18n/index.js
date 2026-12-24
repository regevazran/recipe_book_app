import he from './he.js';
export function t(key) { return he[key] ?? he.api; }
export function errorText(error) { return t(Object.hasOwn(he, error?.message) ? error.message : 'api'); }
