import {consumeAccessFragment, savedCode, forgetCode, activate} from './data/access.js';
import {validateConfig} from './data/envelope.js';
import {accessScreen} from './ui/screens/access.js';
import {element} from './ui/dom.js';
import {t, errorText} from './i18n/index.js';
// Remove the capability before loading configuration or routing.
let incoming = consumeAccessFragment();
const root = document.getElementById('app');
let client = null, config;
function render(initialError = '') {
 root.replaceChildren(accessScreen({connected: Boolean(client), initialError,
  onActivate: async code => { client = await activate(code, config); location.hash = '/access'; render(); },
  onForget: async () => { client?.clear(); client = null; await forgetCode(); render(); },
  onProbe: () => client.probe()
 }));
}
async function boot() {
 root.replaceChildren(element('p', t('working')));
 try {
  await new Promise((resolve, reject) => {
   const script = document.createElement('script'); script.src = './config.js';
   script.onload = resolve; script.onerror = () => reject(new Error('config')); document.head.append(script);
  });
  config = validateConfig(window.CONFIG);
 } catch { incoming = null; root.replaceChildren(element('h1', t('title')), element('p', t('config'), 'error')); return; }
 try {
  const code = incoming ?? await savedCode(); incoming = null;
  if (code) client = await activate(code, config);
  render();
 } catch (error) { incoming = null; render(errorText(error)); }
}
void boot();
