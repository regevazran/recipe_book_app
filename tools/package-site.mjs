// Packaging only: no compilation, bundler, npm packages or runtime dependencies.
import {mkdir, copyFile, readFile, writeFile, rm} from 'node:fs/promises';
import {dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {validateConfig} from '../js/data/envelope.js';
const allowlist = [
 'js/ui/components/tags.js', 'js/data/tags.js',
 'js/ui/components/photo-editor.js',
 'index.html', 'robots.txt', 'manifest.webmanifest', 'sw.js',
 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
 'css/tokens.css', 'css/base.css', 'css/layout.css', 'css/components.css', 'css/screens.css',
 'js/main.js', 'js/router.js', 'js/state.js', 'js/i18n/index.js', 'js/i18n/he.js',
 'js/data/access.js', 'js/data/envelope.js', 'js/data/dropbox.js', 'js/data/auth.js', 'js/data/cache.js', 'js/data/recipes.js', 'js/data/images.js',
 'js/ui/components/ingredient-list.js', 'js/ui/components/growing-text.js', 'js/ui/dom.js', 'js/ui/components/header.js', 'js/ui/components/banner.js', 'js/ui/components/card.js', 'js/ui/components/dialog.js',
 'js/ui/screens/access.js', 'js/ui/screens/auth.js', 'js/ui/screens/home.js', 'js/ui/screens/recipe-view.js', 'js/ui/screens/recipe-edit.js', 'js/ui/screens/admin.js'
];
try {
 const envelope = JSON.parse(process.env.DROPBOX_TOKEN_ENVELOPE);
 const config = validateConfig({DROPBOX_APP_KEY: process.env.DROPBOX_APP_KEY, DROPBOX_TOKEN_ENVELOPE: envelope,
  ADMIN_USERNAME: process.env.ADMIN_USERNAME, MAX_USERS: 20, PBKDF2_ITERATIONS: 200000});
 if (config.DROPBOX_APP_KEY.includes('REPLACE')) throw new Error();
 const serialized = 'window.CONFIG = ' + JSON.stringify(config, null, 2) + ';\n';
 const hash = createHash('sha256').update(serialized);
 await rm('_site', {recursive: true, force: true});
 for (const path of allowlist) {
  const content = await readFile(path); hash.update(path).update(content);
  if (!path.endsWith('.png') && /REPLACE_WITH_|__[A-Z_]+__/.test(content.toString())) throw new Error();
  await mkdir(dirname('_site/' + path), {recursive: true}); await copyFile(path, '_site/' + path);
 }
 await writeFile('_site/config.js', serialized);
 const source = await readFile('sw.js', 'utf8');
 const version = hash.digest('hex').slice(0, 20);
 await writeFile('_site/sw.js', source.replace("const VERSION = 'local-v1';", 'const VERSION = ' + JSON.stringify(version) + ';'));
 console.log('Public artifact assembled. Shell version: ' + version);
} catch {
 console.error('Packaging failed. Check public variables, envelope schema and source placeholders.'); process.exitCode = 1;
}
