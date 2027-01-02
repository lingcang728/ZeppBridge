# ZeppBridge security and privacy boundaries

This page describes the data flows and deletion scope of the current
implementation. It is not a claim of absolute safety: the Windows installers are
not code-signed, the macOS build is only ad-hoc signed, the health database is
plaintext by default, and behaviour across every account type and region has not
been verified against live services.

[简体中文](security-and-privacy.zh-CN.md)

## Credentials

- The app token uses Windows Credential Manager, macOS Keychain, or Linux
  Secret Service by default, under `com.zeppbridge.app`, keyed by user ID. The local API token
  is a separate entry named `local-api-token`.
- macOS and Linux can explicitly opt into a plaintext `credentials.json`
  protected by file permissions (`0600`, data directory `0700`). It is never
  silently enabled on a system-store failure. Linux also supports a read-only
  environment store. See the [macOS](../guides/macos-credentials.md) and
  [Linux](../guides/linux.md) credential guides before choosing an alternative.
- `auth.json` lives in the active data directory and holds only authentication
  metadata (version, user ID, region host, updated-at), even with file storage.
  `auth.user-id` next to it is a backup of the user ID, used so "clear
  credentials" can still find the right entry if `auth.json` is damaged.
  File-stored tokens travel with manual copies of that directory, so do not
  share `credentials.json` with a library copy.
- Startup recovery rebuilds the sync manager from that metadata plus the
  credential store. When the credential is missing or invalid, Settings says
  re-authentication is needed and the token never appears in a status response.
- Web sign-in reads the session cookies inside its own window, extracts the user
  ID and app token, and writes them straight to the credential store.
  `login://status` returns only `state`, `message`, `page_url`, `code` and,
  when relevant, a recovery or account-conflict notice that shows the last four
  digits of the user IDs — never a token.
- A token is still sensitive data. Do not log it, paste it into an issue, commit
  it, send it to a third party, or share it publicly.

## Network and regions

- Syncing is not an offline feature: once you press verify or sync, ZeppBridge
  makes HTTPS requests to the Zepp region host configured for your account.
- The connector accepts only origins of the form `https://api-mifit*.zepp.com`
  or `https://api-mifit*.huami.com` — no arbitrary domains, paths, queries,
  fragments, embedded credentials or uncontrolled ports.
- The HTTP client has a 30-second timeout (plus a 10-second connect timeout),
  does not honour env/system proxies, and classifies 401/403, 404, 429/5xx
  and other non-2xx responses, with a bounded retry budget.
- The sign-in window may navigate only over HTTPS, to `*.zepp.com` /
  `*.huami.com`. Third-party sign-in pages (Google, Apple, WeChat, Xiaomi,
  Facebook, Amazfit US) are blocked since 3.0.1; use the Zepp account password
  instead. `about:`, `data:` and `blob:` URLs are rejected. Region probing
  only touches API origins on the allow-list.
- There is no LAN HTTP proxy, and no system or user CA is installed.
- The desktop app's local REST API binds only to `127.0.0.1:43921`; the
  address is fixed in code and no setting changes it. It does not listen on LAN
  addresses, offers no CORS, and exposes only read-only routes: a health probe,
  a workout-series route and `/v1/records`. **It is off by default**; it starts listening only after
  you enable it in Settings, and every request needs a token (`zbk_` prefix,
  compared in constant time). The token can be rotated at any time, which
  invalidates the old one immediately; turning the switch off releases the port.
  The request line, individual headers and total header size are all capped —
  an oversized request is rejected rather than read into memory.
- Only the headless `zeppbridge-cli serve` and `zeppbridge-cli web` (Docker, a
  server) can listen beyond this machine, and only when you set their address
  yourself; without it, they too listen on `127.0.0.1` only.
- `serve` listens where `ZEPPBRIDGE_LISTEN` says. A non-loopback address needs a separate
  pull token (at least 32 characters, read-only, limited to `/v1/*` and
  `/health`, revocable on its own with `zeppbridge-cli pull-token revoke`), or
  serve refuses to start. Each source address is rate-limited, and one that
  fails authentication 10 times in a minute is locked out for 10 minutes. The
  transport is plain HTTP: keep it on a container-internal network (the compose
  example publishes no port) or behind an HTTPS reverse proxy. No route ever
  returns credentials, and `/v1/records` returns GPS tracks only when the
  request asks for `include_gps=true`.
- `web` listens where `ZEPPBRIDGE_WEB_LISTEN` says. It needs its own token (`ZEPPBRIDGE_WEB_TOKEN`, at least 32
  characters) on every address, loopback included, and exchanges it for an
  `HttpOnly`, `SameSite=Strict` session cookie. It answers a fixed list of
  read-only commands on a read-only database connection, refuses requests coming
  from other sites, cannot be embedded in another page, and locks out an address
  for 10 minutes after 10 failed sign-ins in a minute. The transport is plain HTTP: use an SSH tunnel or an HTTPS reverse proxy
  from another device. Its log has request paths and status codes, never tokens or
  data.
- `zeppbridge-mcp` speaks stdio only and **listens on no port**. Health data is
  read through a `PRAGMA query_only` connection. A few tools write your own
  notes — injuries, life events, races, shoes, workout notes and types, coach-note
  proposals — through a separate short-lived connection; each write is recorded
  in a ledger the app shows and can undo. Two tools reach the network on request:
  `sync_now` runs the CLI's sync, and `publish_training_plan` sends a plan to
  your watch through the official channel (`zeppbridge.com` and
  `api-open.zepp.com`), and only after you turn on "allow AI to publish" in
  Settings. Responses carry no tokens, cookies, full account identifiers or
  absolute local paths.
- `zeppbridge-cli` reaches the network for `sync`, `probe` and `details`.
  These use the same connector and host allow-list as the desktop app;
  `details --channel official` uses the official channel described below. The CLI
  does not sign in and never prints a token; `export --out` echoes back only the
  path you gave it, without resolving it to an absolute path.

## Zepp account authorization (official API)

The official Zepp Open Platform requires a server-held app secret, so this is
the one part of ZeppBridge that goes through a server we run
(`zeppbridge.com`, the same Cloudflare Pages Functions + D1 project as `zeppbridge.pages.dev`).

- **What the server holds permanently:** the app ID and app secret (Cloudflare
  Secrets, never in the repository or the desktop binary), and for each Zepp
  user ID that completed authorization its SHA-256 plus first and last seen
  times. No names and no raw IDs are stored, but the hash is unsalted and Zepp
  user IDs are numbers, so treat it as pseudonymous rather than anonymous.
- **What it holds briefly:** while an authorization is in flight, the SHA-256
  of the browser `state` and of a one-time claim secret, and — once Zepp
  returns — the token set encrypted with AES-GCM under a separate server key.
  The row is deleted when your ZeppBridge claims it, and anything unclaimed is
  purged after 10 minutes.
- **Who can claim the tokens:** only the process that knows the claim secret.
  The `state` appears in the browser address bar; the claim secret never does,
  so browser history or a shoulder-surfer cannot collect your tokens. Tokens
  are handed out exactly once.
- **Refreshing:** the desktop sends its current tokens to `/api/zepp/oauth/refresh`;
  the server adds the app secret, forwards the request to Zepp and returns the
  new set. Nothing is stored.
- **The browser only ever sees fixed text.** Authorization codes, states,
  tokens and Zepp's error descriptions are never echoed into a page or a
  redirect.
- **On this computer:** the access and refresh tokens are two separate entries
  in the OS credential store; `official.json` in the data folder holds the user
  ID, your Zepp nickname, connection time, expiry and whether you need to
  authorize again. The official client talks only to `zeppbridge.com` (falling
  back to `zeppbridge.pages.dev`, the same project, when the first is
  unreachable) and `api-open.zepp.com`, and follows no redirects.
- **Disconnect** asks Zepp to revoke the authorization, then deletes the local
  tokens. It never deletes health data. Zepp removes training plans published
  through the authorization when it is revoked, and the local plan ledger is
  cleared to match.

## The three kinds of "export" have different boundaries

Confusing them causes real privacy accidents — sending a whole-database
snapshot as if it were "the data for the AI" hands over every raw payload.

| | Contents | Redaction | Who can read it |
|---|---|---|---|
| **JSON / CSV / GPX** | Normalised data for the selected range | None automatic; you choose the range | Any tool |
| **Database snapshot** | The entire `zepp.db`, including raw payloads and provenance | **None** | ZeppBridge only |
| **AI hand-off package** | The range you picked | Authentication fields, account, device, serial numbers and precise coordinates removed automatically | The model you chose |

Snapshots stay in `data/backups/` on this machine. They are never uploaded, and
they are not encrypted — like `zepp.db` they are plaintext SQLite. On a shared
computer, use separate operating-system accounts.

## The web sign-in session

Sign-in runs in its own window and times out after 15 minutes. Cancelling,
closing the window, starting a new sign-in or "clear credentials" all invalidate
the previous attempt. The sign-in window has no access to app commands beyond the
main window and `zepp-login`. Do not share the sign-in URL with anyone you do not
trust.

## The health database

- The database and raw payloads live in `zepp.db` inside the data directory, as
  plaintext SQLite. There is no whole-database encryption and no remote backup.
  The data directory is `data/` next to the program on Windows (portable and
  installed), `~/Library/Application Support/com.zeppbridge.ZeppBridge/data` on
  macOS, and the XDG data directory on Linux (Flatpak: `~/.var/app/com.zeppbridge.app/`).
  `ZEPPBRIDGE_DATA_DIR` overrides it. The WebView cache sits in `webview/`
  inside it.
- Logs are in `logs/zeppbridge.log` in the data directory (rotated, three files
  of up to 2 MiB). They never contain tokens or health values, but the startup
  lines include the program and data folder paths, which may contain your system
  user name. Look before you send a log to anyone.
- SQLite runs with WAL, foreign keys, migrations, de-duplication and raw
  provenance. Canonical health rows point back at the raw record they came from,
  so any value can be traced to its source.
- Retention is yours to choose between 1 and 365 days, defaulting to 365.
  Cleanup is based on the health record's own timestamp and removes old
  canonical rows plus unreferenced raw rows after a successful sync. With
  "long-term archive" turned on, syncing never cleans up. Cleanup cannot be
  undone, so take a snapshot first.
- Encoded or compressed `band_data` payloads may be kept as raw only and marked
  `unverified`. The program never fabricates sleep stages out of content it
  could not decode.

## Handing data to an external AI

"Send to AI" (a workout's detail page, or an analysis task on `/ai`) first
builds a structured export locally (`prepare_ai_handoff` / `ai_task_prepare`)
for the chosen range and data types, then recursively
removes authentication fields (token, cookie, authorization, credential and
other authentication keys) along with account, device and serial identifiers and sleep/training
record IDs. `route`, latitude/longitude and other precise coordinates are
removed entirely by default; they are kept only if you deliberately enable
"include precise GPS route" and pass a second confirmation. Authentication data
is never exported, and `redactions` plus `metadata` record which policy applied.

A redacted JSON payload of 2 MiB or less goes to the clipboard together with the
prompt. Above that threshold the clipboard gets only the prompt and a note
asking you to upload the generated file, while the redacted JSON is written to
`zeppbridge-ai-handoff.json` on your Desktop — or, when no Desktop directory can
be resolved, to `exports/` in the app data directory. A
clipboard failure does not open the browser; if the browser fails to open, the
copied content is kept so you can retry. The eight destination URLs are hard-coded — your input and your prompt cannot
change them, and they carry no query parameters, health data or prompt text.

The hand-off only copies and opens the destination site. It performs no page
injection, no automatic sign-in and no automatic submission. The account,
network, retention and privacy policy of the external AI site are yours to
confirm; seeing the page in a preview does not mean anything was submitted.

## Push to your own site

No health data is uploaded by default. The feature lives under Settings › Beta
lab › Personal Agent options and is off by default; while it is off there is no
push entry anywhere in the app and any configured push is paused. Only after you
yourself turn it on and enter your own site address and connection code
(or take over an existing ZeppBridge Cloud setup on this computer with one
click) does ZeppBridge send data, encrypted, to that address after each sync —
and never to ZeppBridge or any third party. With no enabled push destination the
push code reads nothing from the database and sends no request.

- **Only to the address you entered**: https only, redirects are not followed;
  no user name or password, `?` or `#` in the address, and no bare IP.
- **The site only holds ciphertext**: every object is gzipped and then encrypted
  with your data key (AES-GCM), so the site itself cannot read it. Your phone or
  Personal Agent reads it with a separate read-only key you hand out.
- **No GPS**: a hard check before sending aborts the whole round if any
  coordinate field is found.
- **Keys live only in the system credential store** (account `push:<target>`);
  a key-looking field in `data/push/targets.json` is rejected. The interface
  only knows whether a connection code is saved and never shows it again.
- **Logs and results record counts, byte sizes and error codes only** — no data,
  no credentials from the address, no keys.
- "Remove" deletes the settings, the keys and the push records. Data already on
  your site stays there; delete it on the site's side. Uninstalling with "delete
  app data" also deletes the push keys.
- The site template lives in
  [lingcang728/ZeppBridge-Cloud](https://github.com/lingcang728/ZeppBridge-Cloud): a
  Cloudflare Worker plus `uploader/keys.mjs`, which creates the connection code. Deploying
  it and creating keys work on Windows, macOS and Linux; ZeppBridge does the uploading
  itself, so no extra component is needed.
- Taking over from the ZeppBridge Cloud component only reads its `config.json`
  and its upload key from Credential Manager; nothing of the component is changed
  or deleted. While its scheduled tasks still exist the interface suggests
  removing them so the data is not uploaded twice.

## Voluntary problem reports

When a device or workout type is not recognised, or data looks wrong, you can
stamp "Attach a de-identified diagnostic report" on a letter to the author and
send it with the letter (open it from the pen in the top bar, "Write to the
author" in Settings, or the empty envelope in the letter box). The report is only
sent when you send the letter. The app
never reports anything in the background, and never creates or replies to GitHub
issues.

The desktop app uses a separate HTTPS client with no Zepp cookie jar, sending a
strongly typed allow-listed report only to
`https://zeppbridge.com/api/feedback`. The permitted fields are: app and
parser version, operating system, database schema version, the field names and
JSON types in the device response, safe product-name and short-model hints
and model numbers for the devices the catalogue cannot identify, the count of
unrecognised devices, unrecognised workout codes with record counts, the
count of type conflicts, and the numeric error code from the most recent request
the Zepp cloud rejected (the number, which data stream and when — never any text
the cloud returned), the report category, workout type corrections you made
(workout code, how ZeppBridge read it, the type you chose and a record count),
and an optional note you type (up to 500 characters; local paths and things that
look like keys are removed before sending). The report schema has no fields for accounts, tokens, cookies, serial numbers,
device IDs, MAC addresses, GPS, health values, raw responses or local paths.

Model numbers (`modelIdentifierHints`) are strings of the exact form
`deviceSource:integer`. The value must be a JSON integer in the device response,
within 0–99,999,999, and **only devices the catalogue (based on Zepp's official
table) cannot identify are included**. Identified devices, scales and the
`deviceType` family code are never sent (from 3.1.1; earlier versions also sent
the model and firmware of identified devices, which the server now drops instead
of storing). They describe *which model of watch*, not *which watch*, and the
shape is pinned on both the client and the Pages Function, so a serial number, a
MAC address or any string cannot get in.

A model picked by hand in the device picker **stays on this computer**. 3.1.0 and
earlier offered an opt-in to share the pick so the next catalogue could recognise
the device; that upload was removed in 3.1.1.

The Pages Function re-runs strict schema, field-count and 32 KiB size checks
before writing to a private D1 database. There is no public read route, and the
response returns only a random report number. D1 is used solely to locate
catalogue and parser compatibility problems — never for profiling, usage
statistics or health analysis. To limit abuse, the server also keeps a per-day
counter keyed by a SHA-256 of the date and your IP address with a fixed public
prefix. That hash is not salted with a secret, so it is not anonymous with
respect to the IP address.

### Workout structure samples

For a workout the app cannot read yet (for example the per-length strokes, rests at the wall and stroke counts of a pool swim), a diagnostic report is not enough: the author needs to see how the raw data for one workout is shaped. The letter to the author has a "Sample" stamp that attaches a structure sample of one workout (the most recent one by default, or the workout you came from when you use "Write to the author" on a workout's detail page). Once attached, you can open it and read the whole sample before deciding to send it.

The app builds the sample from an allow list, in one format only (`zeppbridge.workout-structure-sample.v1`):

- **Kept**: the field names, nesting and JSON types of the raw data stored for that workout (its entry in the workout list, the detail, splits and laps); sport and stroke codes, pool length, number of lengths, stroke counts, distances, durations, pauses, enumerations and version numbers. Each `lap` row keeps its columns as they are, except the average heart-rate column and the one that looks like the maximum, which become 0. Point-by-point series keep the time offset of each row.
- **Replaced**: every other value, such as heart rate, calories, body weight, altitude, SpO₂ and temperature, becomes a 0 of the same type. Strings the app does not recognise, including workout notes and device names, become `<text>`. Strings that contain JSON are cleaned inside with the same rules.
- **Removed**: coordinates, tracks, places, cities, weather and time zones are removed as whole fields, and so are account, device ID, serial number, MAC, paired device, gear ID, third-party workout ID and token fields. No local paths are included.
- **Shifted**: absolute times such as start, end, creation and update times are shifted together so that the workout starts at 2000-01-01T00:00:00Z. The intervals between them stay the same.
- The sample lists which fields were removed and how many values were replaced and times shifted.

The sample travels with the letter: the letter is sent first, then the sample is uploaded as an attachment to `https://zeppbridge.com/api/letters/attachment` and kept, like images, in the author's private Cloudflare R2 bucket (one per letter, at most 1 MB, deleted together with its record after 30 days). The server accepts only this JSON format within that size, not arbitrary files. Until it is uploaded, the sample waits on this computer in `data/letters/attachments/` and is removed once uploaded.

## Letters to the author

Replies written in the letter box go to zeppbridge.com and are stored in the author's D1 table `letter_replies`, separate from problem reports.

- The first time you send one, the app generates a random install id (UUID v4). It is **not tied to your account**, and the server keeps only a SHA-256 of it (with a fixed public prefix; the random id itself is what makes it hard to guess). Sending is rate-limited with the same kind of per-day IP hash as problem reports.
- Before sending, local paths are removed and words that look like credentials, serial numbers or email addresses are blanked. The limit is 5,000 characters. Only replies marked "may quote anonymously" can be quoted in the next letter.
- Receipts are fetched by install id: the handling status and, from 3.1.1, the author's one-to-one reply. Receipts never return your own text. The author's reply is returned, so anyone holding this computer's `data/letters/state.json` (which contains the install id) can read what the author wrote back. The author does not put your personal details in a reply.
- Your sent text and the author's reply stay on this computer. Replies that have been handled for 180 days are deleted from the server when the author runs the clean-up (a copy is exported to the author's own computer first); unhandled replies are kept.
- Images (up to 3 per reply, picked or pasted as screenshots): only images you add yourself are uploaded. The app re-encodes them as JPEG first, at most 2,000 pixels on the long edge and 1 MB each, so the original EXIF data (capture time, camera model, GPS location) is not sent. What the picture shows, such as health values in a screenshot, is sent as it is, so check it before sending. Images are kept in the author's private Cloudflare R2 bucket with no public link, and only the author can fetch them. Images can only be added to replies sent within the last 7 days, and they are deleted together with their records after 30 days. Until they are uploaded, images wait on this computer in `data/letters/attachments/` and are removed once uploaded.

## "Clear credentials" versus "clean up data"

### Clear credentials

- Invalidates the web sign-in session;
- Deletes the token for the current user ID from the system credential store (or `credentials.json`);
- Deletes the `auth.json` metadata;
- Clears the in-memory sync manager, auth state and warnings;
- **Keeps** the existing health database, canonical records and raw records.

### Clean up old data

- Triggered from Settings via `cleanup_old_data`, with the day count limited to
  `1–365`;
- Deletes canonical records (metric, daily, sleep, workout and so on) outside
  the window;
- Deletes old raw records no longer referenced by any canonical record;
- Does **not** delete any token unless you separately press "clear
  credentials".

### Start over with a different account

Deletes the tokens of both channels, moves the whole data folder aside to
`data-before-<time>` and starts an empty library. It does not revoke the official
authorization, because you may authorize the same account again.

### Uninstalling (Windows)

Ticking "delete app data" in the uninstaller deletes the tokens of both channels
and the `data` folder, including the local API token (`local-api-token`).

For a complete wipe on other platforms, use the in-app actions first, then open
the data folder, check what remains, and handle it according to your own backup
policy.

## Telemetry statement

ZeppBridge has no automatic product telemetry, usage statistics or background
crash reporting. Syncing, credential verification, web sign-in, update checks and
the reports and letters you explicitly send do produce network traffic. The
destinations are limited to:

- the site you set up under "Push to your own site" (only after you add and
  enable it; the content is encrypted);
- the Zepp region service you configured, after host validation;
- the official Zepp / Huami pages the sign-in window visits;
- `zeppbridge.com` (or `zeppbridge.pages.dev`): voluntary problem reports,
  letters (with any images you attach) and receipts, and the
  official-platform authorization relay;
- `api-open.zepp.com`, for the official channel;
- GitHub, to check for and download updates (`latest.json` and the installer of
  the latest release).;
- the AI site you pick in "Send to AI", and the Zepp authorization page, opened
  in your own browser;
- `tile.openstreetmap.org`, **only** after you switch a workout's route card to
  "Map" and agree (off by default; "Just this once" or "Always"). Loading the
  visible tiles tells OpenStreetMap roughly where that workout was; no tiles are
  prefetched or stored offline, and the route itself is drawn locally;
- the app's own local Tauri IPC.

Once you turn it on in Settings, ZeppBridge exposes a read-only local API while
it runs. `GET /workouts/{id}/series` and `/v1/records` return no authentication
fields, but they can include heart rate, cadence and (the series always,
`/v1/records` only with `include_gps=true`) precise GPS. Other local processes
on the machine can reach it with the token, so only run software you trust. The
listener stops when you turn the switch off or quit the tray process.

## Known limitations

- The Windows installers are not code-signed, so browsers and SmartScreen may
  warn. Release builds carry GitHub build-provenance attestations, and every
  release lists SHA-256 checksums.
- The macOS build is ad-hoc signed only — no Apple Developer ID and no
  notarisation. See the install section of the [README](../../README.md).
- The health database is plaintext.
- The server-side hashes of Zepp user IDs and of IP addresses (for rate limiting)
  use no secret salt; see above.
- Update checks happen only while the app is running; there is no background
  service.
- Sign-in has not been verified on every region and account type.

Engineering gates are in the [development guide](../development/development.md).
