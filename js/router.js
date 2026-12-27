export function route() {
 const hash = location.hash;
 if (/^#\/(access|login|home|new|admin)$/.test(hash)) return {name: hash.slice(2)};
 const match = hash.match(/^#\/(recipe|edit)\/([0-9a-f-]{36})$/i);
 return match ? {name: match[1], id: match[2]} : {name: 'unknown'};
}
export function navigate(path, replace = false) {
 if (replace) { history.replaceState(null, '', '#/' + path); window.dispatchEvent(new HashChangeEvent('hashchange')); }
 else location.hash = '/' + path;
}
