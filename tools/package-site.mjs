// Packaging only: no compilation, bundler, npm packages or runtime dependencies.
import {mkdir, copyFile, readFile, writeFile, rm} from 'node:fs/promises';
import {dirname} from 'node:path';
import {validateConfig} from '../js/data/envelope.js';
const allowlist = [
 'index.html', 'robots.txt',
 'css/tokens.css', 'css/base.css', 'css/layout.css', 'css/components.css', 'css/screens.css',
 'js/main.js', 'js/i18n/index.js', 'js/i18n/he.js',
 'js/data/access.js', 'js/data/envelope.js', 'js/data/dropbox.js',
 'js/ui/dom.js', 'js/ui/screens/access.js'
];
try {
 const envelope = JSON.parse(process.env.DROPBOX_TOKEN_ENVELOPE);
 if (Object.keys(envelope).sort().join(',') !== 'ciphertext,iv,version') throw new Error();
 const config = validateConfig({
  DROPBOX_APP_KEY: process.env.DROPBOX_APP_KEY,
  DROPBOX_TOKEN_ENVELOPE: envelope,
  ADMIN_USERNAME: process.env.ADMIN_USERNAME,
  MAX_USERS: 20, PBKDF2_ITERATIONS: 200000
 });
 if (config.DROPBOX_APP_KEY.includes('REPLACE')) throw new Error();
 await rm('_site', {recursive: true, force: true});
 for (const path of allowlist) {
  const content = await readFile(path, 'utf8');
  if (/REPLACE_WITH_|__[A-Z_]+__/.test(content)) throw new Error();
  await mkdir(dirname('_site/' + path), {recursive: true});
  await copyFile(path, '_site/' + path);
 }
 await writeFile('_site/config.js', 'window.CONFIG = ' + JSON.stringify(config, null, 2) + ';\n');
 console.log('Public artifact assembled from explicit allowlist.');
} catch {
 // Never echo malformed input: repository variables may have been misconfigured with secrets.
 console.error('Packaging failed. Check public variables, envelope schema and source placeholders.');
 process.exitCode = 1;
}
