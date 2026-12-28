# Recipe Book PWA — Specification v2 (for the coding agent)

> This is the revised implementation specification for the first, minimal functional release (v1 of the app). It supersedes the previous specification. Do not build future features.

## 1. What we are building

A personal/family **recipe book web app**, installable on phones (PWA) and usable in desktop browsers.
Each family member has an account (username + password) and a **separate personal recipe book in the UI**, not a shared family book. All persistent cloud data lives in the **owner's Dropbox App folder**. There is **no backend, including no serverless API**: all application logic runs in the user's browser. Access to the app's Dropbox data starts with a private family access link or its equivalent access code. Anyone who holds it may self-register (subject to the account cap).

**Trust model:** this is a trusted-family prototype, not a secure multi-tenant service. Family members share one Dropbox authorization and could deliberately bypass UI-level account separation, passwords, admin controls and limits; they could read, alter or delete all app data. A person with only the public GitHub Pages URL must not receive a usable Dropbox credential. The complete family access link is sensitive and should only be shared privately. Never claim stronger per-user authorization.

**Version 1 must be very simple.** Its job is to prove the basics work end to end (sign up, sign in, add/edit/view/delete a recipe with one photo, view offline, installable, deployed). Extras come later.

### Guiding principles (these override convenience)
1. **Minimal v1.** Build only what this spec lists. Do not add features, settings, or abstractions "for later", except where this spec asks for a structural hook.
2. **The visual design must be cheap to change in code.** The owner will experiment a lot with the look. See section 5 — these are hard requirements, not suggestions.
3. **No backend, no build step, no framework, no runtime dependencies.**

## 2. Out of scope for v1 (do NOT build)

Search or filtering, categories/tags, recipe source/link field, prep time/servings fields, servings scaling, shopping list, recycle bin/undo, offline editing or sync queue, multiple photos per recipe, end-to-end encryption of recipes/photos, sharing recipes between users, password reset flow, user-facing theme/dark-mode setting, notifications, analytics, automated test framework, TypeScript, bundlers, npm dependencies, any server code.

## 3. Technical constraints

- Plain **HTML, CSS, JavaScript (ES modules)**. No framework, no transpiler, no bundler, no npm runtime dependencies. Target current Chrome (including Android), Safari (including iOS 16.4+) and Firefox.
- Talk to Dropbox with plain `fetch` against the **Dropbox HTTP API v2**. Do not use the Dropbox SDK.
- Hosting: **GitHub Pages** (public repository, free plan), deployed by a **GitHub Actions workflow**. The site is served from a sub-path (`https://<user>.github.io/<repo>/`), so use **relative URLs everywhere** (`./...`), `start_url: "./"`, and a service worker registered with scope `./`.
- Local development: `python -m http.server 8000` from the project root, open `http://localhost:8000` (localhost counts as a secure context for the service worker).
- Never use `innerHTML` with user-provided strings (titles, ingredients, notes, usernames). Use `textContent` / DOM APIs.

## 4. Configuration, family onboarding and credentials

The public Pages artifact must **never** contain a plaintext Dropbox refresh token, access token, Dropbox app secret, or the family access key. GitHub Actions secrets do not remain secret if copied into published JavaScript. Do not use a hidden URL or robots directives as security. The Dropbox app key (client ID) is public by design.

Use a high-entropy shared family capability as a minimal compromise compatible with zero backend. The owner runs the local setup helper (sections 7.1 and Appendix A), which:
1. Obtains the owner's scoped Dropbox refresh token using PKCE.
2. Generates a cryptographically random 32-byte family access key using Web Crypto. Encode the key as unpadded base64url (43 characters). **Never derive it from a human-chosen password or short numeric PIN.**
3. Encrypts the refresh token with AES-256-GCM using that key, a fresh random 12-byte IV, and a 128-bit authentication tag. Store the IV and ciphertext (including tag) as base64url. No custom cryptographic algorithms. This encrypts only the shared credential, not the recipe data.
4. Produces the public configuration, and separately displays the complete family link and access code for private distribution. The URL format is `https://<owner>.github.io/<repo>/#access=<base64url-key>`. The access key appears only in the fragment, never in URL query parameters. The app must never transmit it to a remote service, analytics, logs, or GitHub; distribute the private link only to trusted recipients. Do not persist plaintext tokens in the helper.

Public `config.js` (generated at deploy, ignored in Git; a ciphertext-only file):

```js
window.CONFIG = {
  DROPBOX_APP_KEY: "…",
  DROPBOX_TOKEN_ENVELOPE: {
    version: 1,
    iv: "<base64url>",
    ciphertext: "<base64url>"
  },
  ADMIN_USERNAME: "…",
  MAX_USERS: 20,
  PBKDF2_ITERATIONS: 200000
};
```

- Commit `config.example.js` with safe placeholders. Local development downloads/copies the public config from the helper to `config.js`. Neither the family key nor plaintext token belongs in source control or CI.
- The Pages workflow generates public `config.js` using repository variables `DROPBOX_APP_KEY`, `DROPBOX_TOKEN_ENVELOPE` (JSON object), and `ADMIN_USERNAME`. Read them via environment variables and serialize using a JSON encoder; validate the envelope structure and fail the workflow on missing/invalid values. The workflow must not require the plaintext refresh token or family key.
- At bootstrap, before the hash router, consume only the special `#access=<key>` fragment. Validate its exact decoded length (32 bytes); remove it from the address bar with `history.replaceState` before any navigation or logging. On a new device, decrypt the envelope with Web Crypto and perform a Dropbox connectivity check. Persist the family key locally only after successful online verification. If no family key is stored, show a minimal access-code screen. Wrong/missing code, a failed decryption, or a revoked token must produce a localized actionable error without revealing credentials. The access-code screen turns a manually pasted code into the same onboarding flow (needed for installed PWAs with separate storage). Do not put access keys into normal hash routes.
- Persist the access key per app/browser storage origin (e.g. dedicated namespaced IndexedDB entry). This is intentional for convenience: device users with access to app storage can recover it. GitHub Pages project paths under the same hostname share an origin, so do not deploy untrusted code on that origin; path namespacing prevents accidental collisions, not malicious cross-path access. Keep the decrypted refresh token and short-lived Dropbox access token in memory only. Never write them to caches, logs, localStorage or IndexedDB. Clear in-memory access tokens when resetting family access. Do not add analytics or third-party scripts.
- Normal account logout clears the current user session, that user's local recipe/photo cache, and in-memory token values; it retains the family access key so another family member can log in. Add a distinct "Forget family access on this device" action to the login/access screen or menu, with confirmation: clear family access key, current session, and all locally cached user recipes/photos; a fresh private link/code is then required. Keep language preference.
- Use the existing App Folder scope, not Full Dropbox. Include noindex/nofollow meta and a robots.txt as best-effort indexing hints only (a project sub-path robots.txt may not control the hosting origin).
- **Security limits:** anyone who has the family key or an already-authorized device can obtain the shared Dropbox credential, even if they have no account or have been deleted. Account passwords/admin controls only separate ordinary UI use. Never re-use a password from another service here. If the family link or a token is exposed, the owner must revoke the old Dropbox authorization, obtain a new refresh token, generate a new random family key and envelope, deploy updated config, and redistribute the new link. Changing only the encrypted envelope or deleting a user does not revoke an already obtained Dropbox credential. On initial deployment, register the reserved admin account before sharing the link; rotation of an existing authorization must preserve existing data and accounts. Prefer the owner's normal Dropbox backup/recovery options where available.
- If the browser cannot complete PKCE/token refresh or the design cannot be validated against the official Dropbox API, stop and report the blocker. Do not publish plaintext credentials, switch to a broader Dropbox scope, or introduce a backend as a workaround.

This architecture protects the shared credential from visitors who know only the bare public site address, **not from a trusted family member acting outside the app**. The first release must make this distinction clear in the README.

## 5. Design-changeability requirements (hard requirements)

Goal: changing the look of the app should mean editing **CSS files only**, rarely templates, never business logic.

1. **All visual values live in `css/tokens.css` as CSS custom properties** and nowhere else: colors (semantic names such as `--color-bg`, `--color-surface`, `--color-text`, `--color-text-muted`, `--color-primary`, `--color-on-primary`, `--color-danger`, `--color-border`), font families/sizes/weights/line-heights, spacing scale, border radii, shadows, sizes (e.g. `--card-min-width`, `--card-image-ratio`, `--header-height`), transition durations. Other CSS files must use only `var(--…)` for these. No hard-coded colors, px sizes or font names outside `tokens.css`.
2. **No inline styles and no style manipulation in JavaScript.** JS may only add/remove CSS classes or `data-*` attributes.
3. **Semantic, role-based class names** (`.card`, `.card-image`, `.button`, `.button-primary`, `.field`, `.toolbar`), never appearance-based ones (`.red`, `.big`).
4. **CSS split by responsibility:** `tokens.css` (values), `base.css` (reset, typography, elements), `layout.css` (app shell, grids, responsive rules), `components.css` (card, button, field, dialog, toast, banner). Screen-specific rules go in `screens.css`.
5. **Markup is built by small template functions in `js/ui/`** (one per screen/component), kept separate from data and logic code. A screen function takes data and callbacks and returns a DOM element; it contains no Dropbox, auth or storage calls.
6. **Use CSS logical properties** (`margin-inline-start`, `padding-inline`, `inset-inline-end`, `text-align: start`) instead of left/right, so Hebrew (RTL) and English (LTR) work from the same stylesheet. The recipe grid uses CSS grid: `repeat(auto-fill, minmax(var(--card-min-width), 1fr))`.
7. **The shipped default look is deliberately neutral and plain:** light background, one neutral accent color, system font stack. The owner will restyle it later.

## 6. Project structure

```
index.html
manifest.webmanifest
sw.js
robots.txt
config.example.js
.gitignore                    (config.js, .DS_Store, .idea/)
README.md
icons/                        (192, 512, apple-touch-icon; simple placeholder icons)
css/
  tokens.css  base.css  layout.css  components.css  screens.css
js/
  main.js                     (bootstrap: i18n, session, router, service worker registration)
  router.js                   (hash router)
  state.js                    (current user, online status, language)
  data/
    access.js                 (family key import, envelope decryption, onboarding)
    dropbox.js                (token refresh + thin API wrapper)
    auth.js                   (register, login, logout, admin delete user)
    recipes.js                (list, get, save, delete recipes + photo)
    cache.js                  (IndexedDB cache for offline viewing)
    images.js                 (resize/compress photo)
  i18n/
    index.js  he.js  en.js
  ui/
    screens/ access.js  auth.js  home.js  recipe-view.js  recipe-edit.js  admin.js
    components/ header.js  card.js  dialog.js  toast.js  banner.js
tools/
  get-refresh-token.html      (local PKCE + encrypted config/access link helper; NOT deployed)
.github/workflows/deploy.yml
```

## 7. Dropbox integration

Dropbox app type: **Scoped access, App folder**. Permissions: `files.metadata.read`, `files.content.read`, `files.content.write`. All paths below are relative to the App folder root (so `/users.json` means the file at the root of the app's folder).

### 7.1 Authentication (family members never sign in to Dropbox)

- The owner alone authorizes the Dropbox integration once using the local `tools/get-refresh-token.html` helper on `http://localhost:8000`. Use the OAuth 2 authorization code flow with PKCE S256, random OAuth state verified on return, `token_access_type=offline`, and no client secret. Preserve the short-lived verifier/state in session storage for the redirect only, then erase them; clean the returned OAuth query from the address bar. The owner provides the Dropbox app key, reserved admin username, and final Pages base URL. Generate the encrypted public configuration and private family access link/code as in section 4.
- At runtime `access.js` decrypts the refresh-token envelope with the family key. `dropbox.js` exchanges the decrypted refresh token for a short-lived access token: `POST https://api.dropboxapi.com/oauth2/token` with form-encoded `grant_type=refresh_token`, `refresh_token`, `client_id=<app key>` (no client secret). Keep both plaintext tokens in memory only. Refresh shortly before expiry and retry once on a token-expiry 401; coalesce concurrent refresh attempts. Verify exact PKCE/token exchange parameters and Dropbox browser CORS behavior against current official docs.
- **Prototype gate:** Dropbox generally recommends PKCE with short-lived tokens (no refresh token) for pure client-side web apps. The shared long-lived authorization here is a deliberate constrained prototype compromise, not the recommended Dropbox web authorization architecture. Verify the entire actual flow from a browser using a dedicated App Folder and non-sensitive test data before building the rest of the app. If token refresh is blocked by CORS, cannot work without a client secret, or otherwise fails, stop and report; no insecure fallback and no backend.
- Never transmit the family key itself to Dropbox. Keep token responses and raw credentials out of error messages.

### 7.2 Endpoints (orientation only — confirm exact request formats in the official Dropbox HTTP API docs)
- Download: `POST https://content.dropboxapi.com/2/files/download` (arguments in the `Dropbox-API-Arg` header)
- Upload: `POST https://content.dropboxapi.com/2/files/upload` (parent folders are created automatically; use `mode: overwrite`, or `mode: update` with `rev` where noted)
- List: `POST https://api.dropboxapi.com/2/files/list_folder` and `/list_folder/continue`
- Delete: `POST https://api.dropboxapi.com/2/files/delete_v2`
- On `429`, wait for `Retry-After` and retry once. Surface other errors as a readable toast.

### 7.3 Data layout in Dropbox

```
/users.json
/users/<username>/recipes/<recipeId>.json
/users/<username>/images/<recipeId>-<imageVersion>.<webp|jpg>
```

`/users.json`:
```json
{ "schemaVersion": 1,
  "users": { "<username>": { "accountId": "<uuid>", "salt": "<base64>", "hash": "<base64>", "iterations": 200000, "createdAt": "<ISO>" } } }
```
Initialize a missing `users.json` safely using create-only mode (handle a concurrent creator by re-reading). Other failures are not a missing file. Writes to `users.json` must use **optimistic concurrency** (`mode: update` with the `rev` read earlier); on a conflict, re-read, re-apply the change, retry (max 3 times). This prevents two simultaneous registrations from overwriting each other.

Recipe file `<recipeId>.json`:
```json
{ "schemaVersion": 1,
  "id": "<crypto.randomUUID()>",
  "title": "string (required)",
  "ingredients": ["one string per ingredient"],
  "steps": ["one string per step"],
  "notes": "string",
  "imageExt": null,
  "imageVersion": null,
  "createdAt": "<ISO>",
  "updatedAt": "<ISO>" }
```
The example is a recipe without a photo; with a photo, imageExt is "webp" or "jpg" and imageVersion is its UUID. Ingredients are plain strings in v1 (a future version may replace them with structured quantity/unit/name; keep reads tolerant of unknown fields and check `schemaVersion`). To prevent stale edits from referencing an already removed photo, new JSON files use create-only mode and existing recipe edits use the Dropbox `rev` from the opened edit form with `mode: update`. On conflict, keep unsaved input, report that the recipe changed on another device, and let the user reload/retry rather than silently overwrite. Keep this simple; no conflict-merge UI.

## 8. Accounts

- **Registration is open** to anyone who holds the private family link/access code and has successfully activated the device, subject to `MAX_USERS`. A bare public URL without the family key allows only the access-code screen. Check name availability and cap on each optimistic concurrency retry. When the cap is reached, registration shows a clear message.
- Username: 3–24 characters, `[a-z0-9_-]`, stored lowercase (it becomes a folder name). Password: at least 8 characters; allow paste and password managers. Tell users to choose a unique password not used for any other service. Registration asks for username, password and password confirmation.
- Password storage: PBKDF2-SHA256 via Web Crypto, random 16-byte salt, `CONFIG.PBKDF2_ITERATIONS` on creation (use the stored iteration count for verification). Generate a new `accountId` using `crypto.randomUUID()` at registration. Do not log any password. Password hashing is for ordinary UI login only, not an authorization boundary. Verification happens **in the browser** against `users.json`.
- **Session:** after a successful register/login, store `{ username, accountId }` in namespaced `localStorage` after the device has been activated. The user stays signed in until logout, local storage loss, account removal/change, or family access reset/rotation. On startup and when reconnecting **while online**, verify the username and accountId still match in `users.json`; if missing or changed (including deletion/re-registration), clear the session and the local cache and show the login screen. While offline, trust the stored session only for read-only locally cached data. A transient network/API failure should put the app in a read-only cached mode with a connection error/retry, not grant online write access or be treated as a deleted account. Do not rely solely on navigator.onLine; handle failed API requests. Before mutations, confirm the current username/accountId still matches. Clear the current user's cache on logout; namespace each cache by username and accountId to avoid cross-account leakage through normal UI flows.
- Registration and first login on a device require being online.
- **Admin:** the account whose username equals `CONFIG.ADMIN_USERNAME` sees an Admin entry in the header menu and can open `#/admin`. The owner must register this reserved username first, right after the first deployment and before distributing the family link. Never treat the username or admin route as a security boundary.
- Known, accepted limitation: every activated browser obtains the same Dropbox scope. Holders of the family key may bypass ordinary login, account caps, user isolation and admin UI controls. Deleting an account is not revocation of the family key, and an account may register again if it still has the link. Do not present this as secure multi-user authorization.
- Forgotten password: no flow in v1. Manual route, to be documented in the README: the owner removes only that user's entry from `users.json` in Dropbox and leaves the folder `/users/<username>` untouched; the user then registers again with the same username and a new password and sees their old recipes. (The admin screen's Delete is different: it removes the entry AND the user's data, see 9.5. Registration must therefore allow a username whose folder already exists but has no `users.json` entry.)

## 9. Screens and behavior

Navigation uses a hash router: `#/access`, `#/login`, `#/home`, `#/new`, `#/recipe/<id>`, `#/edit/<id>`, `#/admin`. Unknown routes go to access (not activated), home (logged in) or login (logged out). The special `#access=<key>` onboarding fragment is processed before normal routing. Never allow an ordinary route to bypass the onboarding or login screen. Activation is necessary on a new storage origin, even if the account already exists.

### 9.0 Family access screen
App title, language switcher, one access-code field, Activate button and localized help telling users to obtain the private link/code from the owner. Paste is supported. Show clear offline/invalid-code/API failure states. A valid link automatically starts the same activation flow; after success, show Login/Register. Never echo the secret in displayed error text.

### 9.1 Auth screen
Switchable Login / Register forms, app title, language switcher, and Forget family access action. Inline validation messages for every failure (bad format, name taken, wrong password, cap reached, offline).

### 9.2 Home
Header (app title, language switcher, menu: Admin if admin, Log out, Forget family access). Body: **grid of cards**, each with a large photo (fixed aspect ratio from `--card-image-ratio`, neutral placeholder if no photo) and the recipe title. Sorted by `updatedAt`, newest first. A prominent "Add recipe" button. Empty state with a short message. Clicking a card opens the recipe view.

### 9.3 Recipe view
Photo, title, ingredients as a list, steps as a numbered list, notes. Buttons: Back, Edit, Delete. Delete asks for confirmation in a dialog, refreshes the current recipe metadata (and uses a revision precondition if the API supports it), then deletes the recipe JSON and its referenced image. Report a conflict if the record changed or disappeared rather than silently replacing data. No undo.

### 9.4 Recipe create/edit
- Title input (required).
- Photo: a file input with `accept="image/*"` (no `capture` attribute, so the OS offers camera or gallery), preview, remove button. At most one photo per recipe; photo is optional.
- Ingredients: one simple multiline field, **one ingredient per line**, including quantity/unit/name as free text (e.g. `2 cups flour`); show a short localized example. Paste multiple lines at once; no separate quantity or unit fields. Empty/whitespace-only lines are ignored; trim the outer whitespace of each nonempty line.
- Steps: one simple multiline field, **one step per line**, preserving order; use a short localized hint. Empty/whitespace-only lines are ignored; trim outer whitespace. In the recipe view render the stored array as a numbered list. This keeps input fast on phones without adding/removing row controls.
- Notes: multiline field.
- Save / Cancel. While saving, disable the buttons and show progress; on failure keep the form content and show an error.

### 9.5 Admin screen (owner only)
Shows `users: N / MAX_USERS`, and a list of usernames with a **Delete** button (confirmation dialog). Deleting a user removes the folder `/users/<username>` (recipes and images) and the entry in `users.json`. Disable double submission; do not report success until both operations complete (a missing folder is already deleted). Report partial failure clearly and allow retry. Read the current accountId before deletion and verify it before removing a record on each revision-conflict retry. Deletion is destructive and cannot revoke family access or stop a malicious client; the account may self-register again if it retains the link. The admin cannot delete their own account. Non-admin users who open `#/admin` are redirected home.

### 9.6 Photo handling (`images.js`)
- Decode with `createImageBitmap(file, { imageOrientation: "from-image" })` so phone photos keep correct orientation.
- If createImageBitmap fails or is unsupported, try an HTMLImageElement/object URL fallback; release temporary resources. HEIC/HEIF may not be decodable consistently across browsers; show a localized error asking for a supported image (JPEG/PNG/WebP) if decoding fails. Never lose form contents or the old photo on decode failure.
- Scale so the longest side is at most **1200 px**; encode with `canvas.toBlob(..., "image/webp", 0.8)`. If the browser returns a non-WebP blob (older Safari), encode `image/jpeg` at 0.8 instead and use `imageExt: "jpg"`. Target size under roughly 250 KB.
- Upload a new/replacement photo to `/users/<username>/images/<recipeId>-<imageVersion>.<ext>` with a fresh random imageVersion, then save the recipe JSON referencing it. An unchanged photo keeps its existing imageVersion; removing a photo sets both image fields to null. Delete the prior image only after the recipe write succeeds; if JSON save fails, best-effort delete the newly uploaded image and preserve the existing recipe/image. Use unique versions to avoid displaying stale images or overwriting a photo before successful save. Image cleanup failure must not be reported as a failed recipe save; report it separately. When deleting recipes, remove JSON first, then its referenced image; report partial cleanup errors. Failed cleanup (including interrupted uploads) can leave orphan images; document this as an accepted v1 limitation rather than implementing a cleanup subsystem. Use recipe revision checks for edits as specified in section 7.3; never remove a previously referenced image when a stale edit is rejected.

## 10. Offline and PWA

- `manifest.webmanifest`: name, short_name, `display: standalone`, `start_url: "./"`, icons (192, 512), neutral theme/background colors. Include `apple-touch-icon` and the iOS meta tags.
- `sw.js`: precache the app shell (HTML, CSS, JS modules including access, icons, i18n files, manifest and encrypted public configuration) under a **versioned cache name**; serve a coherent shell, update via the service worker lifecycle; bump the cache version when shell/config content changes, remove obsolete caches on activation, and ensure a new successful deploy takes effect on a subsequent online launch without mixing incompatible modules. Use network-first for public config when online with cached fallback for offline launch; when online, a rotated envelope must be used and failure should prompt for the new family access link/code. Do not cache Dropbox API requests/responses or plaintext tokens/family keys in the service worker.
- `cache.js` (IndexedDB), per username/accountId: recipe JSON documents and image blobs keyed by recipeId and imageVersion. Invalidate cached images when the recipe metadata references a different version, or when the recipe is removed. **On startup, after successful create/edit/delete and when returning online while authenticated**, sync: list the user's `recipes` folder, download new/changed recipes (compare Dropbox `rev`), remove cached recipes and associated blobs that no longer exist. Only perform removals after a successful complete folder listing, not on errors or partial pagination. Treat a genuinely missing recipe folder as an empty book, not a generic API/network error. Images are fetched lazily when first displayed, then cached.
- **Offline behavior:** the app opens, shows the cached recipes and photos, and displays an "offline" banner. Add, Edit and Delete controls are disabled while offline. Recipes whose photo was never cached show the placeholder.
- **iOS note:** an app installed to the home screen does **not** share storage with Safari. Never rely on state created in the browser tab; the installed app may start with empty storage and must support entering the family access code before the login screen; the owner can supply the same code from the private family link. Logout and forgetting access have the same behavior in the installed app. This is expected.

## 11. Internationalization

Hebrew and English, user-selectable from a switcher (auth screen and header). Default: Hebrew if `navigator.language` starts with `he`, otherwise English. The choice is stored in `localStorage`. Switching updates `<html lang>` and `<html dir>` (`rtl`/`ltr`) and re-renders the current screen. **All app UI text (including access screen, field labels and error messages, excluding user-generated content and external OS-provided labels) comes from `i18n/he.js` and `i18n/en.js`** (a flat key→string object and a `t(key, params)` helper); no hard-coded UI strings elsewhere. User content (titles etc.) is displayed as typed, with `dir="auto"` on those elements.

## 12. Deployment

`.github/workflows/deploy.yml`, triggered on push to the main branch and manually:
1. Check out the repository.
2. Generate `config.js` from the public variables/ciphertext envelope (section 4); validate schema/required config, and never include plaintext credentials or family key. Use a deterministic build/version identifier in the service worker cache name or equivalent documented version bump for each deployment.
3. Assemble the site artifact via an explicit allowlist: index, manifest, service worker, robots.txt, generated public config, css/, js/ and icons/. Exclude tools/, .github/, README.md, config.example.js, local setup output, spec files, and hidden development files. Fail if unresolved placeholders exist or plaintext credential fields are present.
4. Deploy with the official GitHub Pages actions (`actions/upload-pages-artifact`, `actions/deploy-pages`) using the required permissions (`pages: write`, `id-token: write`) and the `github-pages` environment. Use the current major versions.

## 13. README.md (keep it short)

Document how to run locally; owner-only Dropbox setup/PKCE helper; creation of public encrypted config and private family link/code; GitHub repository variables and Pages deployment; registration of the reserved admin before sharing the link; family onboarding including installed iOS PWA; normal logout vs forget-family-access; recovery of an exposed link (revoke and rotate); and the manual password reset workflow. State the trust/security limitations plainly: the public URL alone does not give usable credentials, but every authorized family device can obtain the same Dropbox access, and UI separation/admin actions are not security boundaries. Recommend using non-sensitive test recipes first and not reusing passwords. Note that offline content is incomplete until synced/photo opened and may be lost if the device/browser clears storage.

Official references (confirm current API/action behavior when implementing):
- Dropbox OAuth guide: https://developers.dropbox.com/oauth-guide
- Dropbox HTTP API v2: https://www.dropbox.com/developers/documentation/http/documentation
- GitHub Pages: https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages
- GitHub Pages publishing: https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site
- Web Crypto AES-GCM: https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams
- URI fragment handling: https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment

## 14. Suggested build order

1. Project skeleton: `index.html`, CSS files with tokens, router, i18n, empty screens.
2. Implement the local PKCE + envelope helper, `access.js`, and `dropbox.js`. Test correct/wrong family key, absence of plaintext credentials from generated files and browser persistence, token refresh, and a non-sensitive test file upload/download/delete from the browser. Set up the minimal deployment workflow here and test from Pages (or a static HTTPS origin equivalent) early, not just localhost. **Stop and report if the token refresh or CORS/client-secret constraint fails; never publish a plaintext token or add a backend.**
3. Family onboarding, register, login, session, logout and forget-family-access.
4. Recipes: list, create, edit, view, delete, with photo upload and compression.
5. Offline cache, service worker, manifest, offline banner.
6. Admin screen and user cap.
7. Finalize deployment workflow, README and manual acceptance checks.

## 15. Acceptance checklist

- A visitor with the bare Pages URL has no usable Dropbox credential and sees the access-code screen; a wrong access key fails cleanly. The correct private link or pasted code activates a new device, cleans the sensitive URL fragment, and allows open self-registration.
- New user registers, is logged in, closes and reopens the app and is still logged in. Normal logout clears user data cache but retains family access; Forget family access clears all device app credentials and user data.
- The same account can log in on a second activated device and see its saved recipes.
- Create a recipe with a photo on a phone; it appears as a card with the photo; open, edit, replace/remove a photo and delete it. Simulate a stale edit from two devices; the stale form is preserved and a conflict error appears rather than silently overwriting or deleting a current image.
- A second account sees none of the first account's recipes in the UI, including normal offline/cache behavior. This is a UI isolation test, not a security/authorization claim.
- With airplane mode on, previously opened recipes and photos can be viewed; edit controls are disabled and an offline banner shows.
- The app can be installed to the home screen on Android and iOS and opens as a standalone app. On an installed app with empty storage, the manual family access code works, followed by normal login.
- Switching language flips direction correctly with no layout bugs (grid, header, forms).
- Changing a color, font, spacing value or card size in `tokens.css` alone changes the whole app accordingly. No hard-coded visual values exist outside `tokens.css`; no inline styles in HTML or JS.
- The admin deletes a user: the user's folder and `users.json` entry are gone, and that user is logged out on their next successful online validation (including when the username has been re-registered with a new accountId). This does not revoke the shared family key.
- The repository and complete deployed artifact contain no raw Dropbox refresh/access token, family access key or client secret. The public envelope is encrypted; no raw token is persisted in device caches. The site works after a push to main; a subsequent update uses the new version. Test from a phone and desktop, and verify both online and cached offline paths. Record checks in a short manual test checklist, not a new automated testing framework.

---

## Appendix — HUMAN ONLY (coding agent: ignore)

### A. Create the Dropbox app and family access link
1. Dropbox App Console → Create app → Scoped access → App folder → choose a unique app name. (Access type cannot be changed later.)
2. Permissions tab: enable `files.metadata.read`, `files.content.read`, `files.content.write`, and submit.
3. Settings tab: copy the App key (public client ID); register the exact redirect URI `http://localhost:8000/tools/get-refresh-token.html`. Keep the app in development status (only the owner's Dropbox account needs to authorize).
4. Run `python -m http.server 8000`, open the helper, supply App key, reserved admin username and full Pages base URL, authorize, and generate the encrypted public config and private access link/code. Save the public config locally for testing. Keep the private link/code in a secure place; do not commit it, paste it into GitHub, or distribute it publicly.
5. Configure the Pages variables using the generated public values. No plaintext Dropbox refresh token goes into CI.
6. Test the complete owner-approved browser flow on non-sensitive test data. Register admin first and then privately share the family link/code.

### B. GitHub setup
1. Public repository (GitHub Pages on GitHub Free requires a public repository). The Pages URL itself is not a security control.
2. Settings → Secrets and variables → Actions → Variables: `DROPBOX_APP_KEY`, `DROPBOX_TOKEN_ENVELOPE` (encrypted JSON only), `ADMIN_USERNAME`. Do not add the raw refresh token or family access key.
3. Settings → Pages → Source: GitHub Actions.
4. Deploy, check that the bare URL cannot access data, activate using the private link and **register the admin username first**. Then distribute the private family link/code to trusted family members.

### C. Open risks to verify during implementation
- Dropbox token refresh from the browser without an app secret (including CORS from Pages) — verify early (build step 2). This is a real implementation gate; client-side web refresh-token use is not Dropbox's default recommendation. No fallback exposing raw credentials or introducing a backend.
- Verify whether the owner’s Dropbox plan has any API, storage, or linked-device limitations that affect this shared-token usage; do not assume each browser is a linked Dropbox client.
- iOS home-screen apps may have isolated storage; confirm code entry and login inside the installed app. Test iPhone gallery/camera photos, supported formats, orientation and the fallback error.
- Anyone with the family access key may access all App Folder data and may re-register. The app cannot enforce individual permissions/admin authorization, prevent deliberate quota abuse or revoke only one family member without a trusted server. Rotating the Dropbox authorization and family key is a group-wide operation.
- IndexedDB/service-worker storage can be evicted or cleared; offline availability is not guaranteed. Dropbox remains the source of truth.
