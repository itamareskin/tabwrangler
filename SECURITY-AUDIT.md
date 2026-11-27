# Tab Wrangler — Security & Privacy Audit

- **Audited:** `tabwrangler/tabwrangler` @ `7ebbde7` (v8.4.0)
- **Fork:** `itamareskin/tabwrangler`
- **Scope:** source, built bundle, manifest/permissions, dependency chain, CI
- **Date:** 2026-08-25

## Verdict

No backdoors, no telemetry, no data exfiltration. The extension is local-only by
construction. The meaningful privacy consideration is **what it stores at rest**,
not where it sends things — because it sends nothing.

## Verified clean

Checked in source *and* in the built bundle (dependency code included), since
auditing source alone would miss a compromised dependency:

| Check | Result |
|---|---|
| Network egress (`fetch`/XHR/WebSocket/`sendBeacon`) | **None reachable** — see note below |
| Telemetry / analytics / tracking | None — zero keyword hits |
| `eval`, `new Function`, `innerHTML`, `dangerouslySetInnerHTML` | None |
| Content scripts | None |
| `host_permissions` / `<all_urls>` | None declared |
| `externally_connectable` | Not declared (so no web-page access) |
| Remotely-loaded code | None |

**Note on the two apparent hits in the bundle**, both benign and confirmed by
reading the call sites:
- The 7 `fetch(` occurrences are TanStack Query's *internal method named
  `fetch`* (`query.fetch(...)`, `observer.refetch(...)`), not `window.fetch`.
- The 2 `XMLHttpRequest` occurrences are FileSaver.js's URL-download branch,
  which is dead code here — `exportData()` always passes a `Blob`.

`background.entry.js` contains no network primitives at all.

## Permissions

`alarms`, `contextMenus`, `favicon`, `sessions`, `storage`, `tabGroups`, `tabs`

All are load-bearing for the feature set. `tabs` is the sensitive one: it grants
the URL and title of every tab. That is unavoidable for an extension whose job is
closing inactive tabs. Critically, there is **no host permission**, so the
extension cannot read page *content*, inject scripts, or intercept requests.

`favicon` renders icons from `chrome-extension://<id>/_favicon/?pageUrl=...`,
which reads Chrome's **local** favicon cache — no network request is made.

## Findings

### 1. Full tab URLs stored unencrypted at rest — MEDIUM (inherent to the feature)

`chrome.storage.local` holds complete `chrome.tabs.Tab` objects in
`persist:localStorage.savedTabs`, plus `tabTimesByPersistKey` and
`lockedTabPersistKeys`, which are keyed by `` `${tab.index}::${tab.url}` ``
(`app/js/tabUtil.ts`).

Extension storage is an **unencrypted LevelDB on disk**:

```
~/Library/Application Support/Google/Chrome/<Profile>/Local Extension Settings/<ext-id>/
```

Full URLs routinely carry secrets: session tokens, password-reset links,
pre-signed S3 URLs, private doc IDs, and query strings generally. Defaults make
this long-lived — `maxTabs: 1000` and **`purgeClosedTabs: false`**, so the corral
persists across restarts indefinitely.

This is not a bug; it is how the corral works. But it is the single largest
privacy surface, and anything with read access to your profile directory (other
local software, a backup, a synced folder) can read it. Same applies to the
export file, which is plaintext JSON.

*Mitigations:* lower `maxTabs`, enable "Clear closed tabs on restart"
(`purgeClosedTabs`), whitelist sensitive hosts so they are never wrangled, and
treat `TabWranglerExport-*.json` as a secret.

### 2. Settings leave the device via Chrome Sync — LOW/MEDIUM (privacy)

Settings are written to `chrome.storage.sync` (`app/js/OptionsTab/OptionsTab.tsx:54`,
`app/js/storage.ts`), which replicates to Google's servers under your Chrome
profile. That payload includes the **`whitelist`** — user-typed URL patterns,
which by nature reveal sites you care about.

**Confirmed: no tab URLs or titles are synced.** `savedTabs` and all
URL-derived persist keys are `storage.local` only. The exposure is limited to
settings plus whitelist patterns.

*Mitigation:* keep whitelist entries coarse (`example.com`, not a full path), or
patch the whitelist write to `storage.local`.

### 3. Backup import is effectively unvalidated — LOW (integrity)

`app/js/actions/importExportActions.ts` validates only
`Object.keys(json).length < 4`, then trusts `json.savedTabs` wholesale and writes
it straight to storage. No schema, type, or URL-scheme checking.

I tested the two obvious escalations and **both fail to exploit**:
- **XSS via `href={tab.url}`** (`ClosedTabRow.tsx:87`): React 19 blocks
  `javascript:` URLs — verified by rendering one, which React rewrites to
  `javascript:throw new Error('React has blocked a javascript: URL...')`.
- **Prototype pollution** via a `__proto__` key in the JSON: verified not
  reachable — the import spreads only the four named keys, and object spread
  uses `CreateDataProperty`, which does not trigger the `__proto__` setter.

Residual risk is real but modest: a hostile backup file can write arbitrary
structures into your storage and populate the corral with attacker-chosen titles
and URLs — convincing phishing entries that look like your own history, which
`chrome.tabs.create` will open on unwrangle. Only reachable if you import a file
someone gave you.

*Mitigation:* only import backups you produced yourself.

### 4. Dependency advisories — LOW (build chain only)

24 advisories in `npm audit`. **23 are `devDependencies`** (webpack, eslint,
jest, postcss, `shell-quote`, `svgo`, `ws`, …) — build/lint/test tooling that is
never shipped in the extension.

One production dependency is flagged: `lodash-es <= 4.17.23` (code injection via
`_.template`, prototype pollution in `_.unset`/`_.omit`). The extension imports
**only `debounce`** (`app/background.ts:25`), so the vulnerable functions are
neither used nor reachable. Worth bumping for hygiene; not a live risk.

Only 3 packages have install scripts (`@fortawesome/fontawesome-free`,
`core-js`, `fsevents`) — all well-known. This audit built with `--ignore-scripts`
and the build succeeded, so you never need to run them.

### 5. No explicit CSP declared — INFO

The manifest declares no `content_security_policy`. MV3's default already
forbids remote script and `eval`, so this is safe as-is; an explicit policy would
be cheap defense-in-depth.

### 6. `runtime.onMessage` reload handler has no sender check — INFO

`app/background.ts` reloads the extension on a `"reload"` message without
validating `sender`. **Not exploitable:** web pages cannot reach `onMessage`
without `externally_connectable` (not declared), and cross-extension messages are
delivered to `onMessageExternal`, for which there is no listener. Noted for
completeness.

## Build reproducibility

- `npm ci --ignore-scripts` — clean
- `npm test` — 71/71 pass, 7 suites
- `npm run build` — succeeds; only bundle-size warnings

## Optional hardening

None of these are required; all are defense-in-depth:

1. Validate `importData` — check `Array.isArray(json.savedTabs)`, coerce the
   numeric totals, and drop any tab whose URL scheme is not `http:`/`https:`.
2. Add an explicit `content_security_policy.extension_pages` to the manifest.
3. Move `whitelist` from `storage.sync` to `storage.local` to keep it on-device.
4. Gate the `runtime.onMessage` reload on `sender.id === chrome.runtime.id`.
5. `npm audit fix` to clear the dev-chain advisories and bump `lodash-es`.
6. Change the `purgeClosedTabs` default to `true` for a privacy-first posture.

## Changes since the audit (fork-only feature)

One feature was added on top of `7ebbde7`. It adds no permission, network
request, content script or dependency. Re-checked 2026-11-27 against
the rebuilt bundle: `background.entry.js` still contains no `fetch(`,
`XMLHttpRequest`, `WebSocket` or `sendBeacon` (the single `EventSource` hit is a
lodash doc comment).

### Custom auto-close times (`urlTimeoutRules`)

Per-URL overrides of the inactivity timeout. Pure local logic. The rule patterns
are stored in `chrome.storage.sync` next to `whitelist`, so Finding 2 applies to
them as well: the patterns (not your tabs) sync through your Google account.

## Maintaining the fork

This audit covers `7ebbde7` only. The fork is pinned there with `upstream`
configured, so re-audit the diff before merging upstream changes:

```
git fetch upstream && git log --oneline HEAD..upstream/main
git diff HEAD..upstream/main -- app/
```
