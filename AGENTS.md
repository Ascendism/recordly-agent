# Agents.md — Recordly Agent Automation Fork

This document is the **normative entry point for AI agents** (and humans writing agent tools) that need to drive this app without clicking the GUI.

| Item | Value |
|------|--------|
| **Upstream** | [webadderallorg/Recordly](https://github.com/webadderallorg/Recordly) (AGPLv3) |
| **This fork** | Agent-oriented control plane on top of Recordly |
| **Control plane** | Opt-in HTTP API on **loopback only** |
| **Default base URL** | `http://127.0.0.1:17834` |
| **Detailed API** | [`docs/AUTOMATION.md`](./docs/AUTOMATION.md) |
| **License / branding** | [`FORK.md`](./FORK.md), [`LICENSE.md`](./LICENSE.md) |

There is **no product-specific integration** in this repository. Any agent, CI job, or demo harness that can HTTP can use it.

---

## 1. Mental model (two surfaces)

```text
┌─────────────────────┐     HTTP 127.0.0.1      ┌──────────────────────────┐
│  Your agent / CI    │ ──────────────────────► │  This app (Electron)     │
│  (Playwright, etc.) │                         │  + Automation API        │
└─────────────────────┘                         └───────────┬──────────────┘
                                                            │
                    ┌───────────────────────────────────────┼───────────────┐
                    │ HUD (record)                          │ Editor (polish)│
                    │  POST /recording/start|stop           │  style/presets │
                    │  select screen                        │  export/start  │
                    └───────────────────────────────────────┴───────────────┘
```

1. **Recording surface (HUD)** — start/stop capture of a display/window (native capture + cursor telemetry when available).
2. **Editor surface** — after a take, style (background, cursor, frame…), apply **Presets**, attach talking-head video, **export**.

Your agent typically: **set look → start record → drive the app under test → stop → (optional webcam file) → export**.

---

## 2. Enable automation (required)

Automation is **off by default**. Launch the app with any of:

```bash
# Environment (recommended for agents)
RECORDLY_AUTOMATION=1
# optional fixed port / token
RECORDLY_AUTOMATION_PORT=17834
RECORDLY_AUTOMATION_TOKEN=your-secret

# Quiet / unattended UI (recommended for agents)
# Keeps HUD + editor windows loaded but HIDDEN. Still needs a real desktop/GPU.
RECORDLY_AUTOMATION_QUIET=1

# Or argv when starting Electron / packaged binary
--automation
--automation-port=17834
--automation-token=your-secret
--automation-quiet
```

**Not true headless:** OS screen capture and GPU export need a logged-in desktop session (physical machine or VM with a display). Quiet mode only avoids visible chrome and focus fights.

**Security:** binds `127.0.0.1` only. Do not reverse-proxy or tunnel this port. Prefer a token on multi-user machines.

### Dev from this repo

```bash
npm install
# Windows PowerShell
$env:RECORDLY_AUTOMATION="1"
npm run dev
```

### Packaged binary

Install/build as usual, then start the executable with the same env vars or argv flags. Confirm:

```bash
curl -s http://127.0.0.1:17834/health
# { "ok": true, "service": "recordly-automation", ... }
```

---

## 3. Prefer the helper client

Do not invent raw `fetch` unless you must. Use the zero-dependency helper shipped in this repo:

| Helper | Role |
|--------|------|
| [`agent/client.mjs`](./agent/client.mjs) | Programmatic client (import from Node ≥18) |
| [`scripts/automation-ctl.mjs`](./scripts/automation-ctl.mjs) | CLI for shells / one-liners |
| `npm run automation:ctl -- <cmd>` | Same CLI via npm |

### CLI quick map

```bash
node scripts/automation-ctl.mjs health
node scripts/automation-ctl.mjs start          # recording start
node scripts/automation-ctl.mjs stop
node scripts/automation-ctl.mjs status
node scripts/automation-ctl.mjs style --file config/automation-presets/example-promo-dark.json
node scripts/automation-ctl.mjs presets
node scripts/automation-ctl.mjs apply-preset --name promo-dark
node scripts/automation-ctl.mjs save-preset --name promo-dark
node scripts/automation-ctl.mjs export-start --format mp4 --quality high --out C:\out\demo.mp4
node scripts/automation-ctl.mjs webcam --path C:\media\talking-head.mp4
```

### Programmatic example

```js
import { createClient } from "./agent/client.mjs";

const api = createClient({
  // baseUrl: "http://127.0.0.1:17834",
  // token: process.env.RECORDLY_AUTOMATION_TOKEN,
});

await api.waitForReady({ timeoutMs: 15_000 });

// Look: either a named Preset (best) or a style JSON patch
await api.applyPreset({ name: "promo-dark" }).catch(() =>
  api.applyStyle({
    background: { kind: "color", value: "#0b1220" },
    cursor: { style: "tahoe", size: 3.2, clickEffect: "ripple" },
    padding: 56,
    shadowIntensity: 0.55,
  }),
);

await api.startRecording();
// … your UI automation (Playwright, OS automation, human) …
await api.stopRecording();

// Optional talking-head file (OBS recording of host). Live device bind is later.
// await api.setWebcam({ sourcePath: "C:\\media\\host.mp4", positionPreset: "bottom-right" });

await api.exportStart({
  format: "mp4",
  quality: "high",
  encodingMode: "balanced",
  outputPath: "C:\\out\\take.mp4", // skips save dialog
});

// Poll until done | error | canceled
const final = await api.waitForExport({ timeoutMs: 10 * 60_000 });
console.log(final);
```

Recipe helper (start → fn → stop → optional export):

```js
import { createClient, withRecordingSession } from "./agent/client.mjs";

const api = createClient();
await api.waitForReady();

await withRecordingSession(api, async () => {
  // drive product UI here
}, {
  style: { background: { kind: "image", value: "tahoe-light" } },
  // presetName: "promo-dark",
  export: { format: "mp4", quality: "high", outputPath: "C:\\out\\take.mp4" },
});
```

---

## 4. Endpoint map (stable contract)

Full tables live in [`docs/AUTOMATION.md`](./docs/AUTOMATION.md). Summary:

### Always first

| Method | Path | Notes |
|--------|------|--------|
| `GET` | `/health` | No auth; probe readiness |
| `GET` | `/status` | Recording + export + source |

### Recording

| Method | Path |
|--------|------|
| `GET` | `/sources` |
| `POST` | `/sources/select-primary` |
| `POST` | `/sources/select` |
| `POST` | `/recording/start` |
| `POST` | `/recording/stop` |
| `POST` | `/recording/toggle` |

### Style (editor)

| Method | Path |
|--------|------|
| `GET` | `/style` |
| `GET` | `/style/catalog` |
| `GET` | `/style/surface` |
| `POST`/`PATCH` | `/style` |

Background kinds: `image` | `video` | `color` | `gradient` | `path`.  
Cursor: `show`, `style` (`macos` \| `tahoe` \| `tahoe-inverted` \| `dot` \| `figma` \| extension ids), size, click effects, etc.

### Presets (same store as GUI “Presets”)

| Method | Path |
|--------|------|
| `GET` | `/presets` |
| `POST` | `/presets/apply` body `{ "id" }` or `{ "name" }` |
| `POST` | `/presets/save` body `{ "name" }` |
| `POST` | `/presets/delete` body `{ "id" }` |

**Best practice for operators:** hand-tune one take in the editor → **Save preset** once → agents only call `apply` by name.

### Export

| Method | Path |
|--------|------|
| `GET` | `/export` |
| `POST` | `/export/settings` |
| `POST` | `/export/start` |
| `POST` | `/export/cancel` |

`export/start` accepts `outputPath` to avoid the OS save dialog.  
Poll `export.phase`: `idle` \| `running` \| `done` \| `error` \| `canceled`.

### Webcam (partial)

| Method | Path |
|--------|------|
| `POST` | `/webcam` |

**Supported now:** file path to a talking-head video aligned to the take.  
**Planned:** live OBS Virtual Cam / device id at record time (see catalog notes). Do not block demos on live cam — use a pre-recorded file.

---

## 5. Recommended agent workflows

### A) Fully automated promo take (quiet UI)

```bash
RECORDLY_AUTOMATION=1 RECORDLY_AUTOMATION_QUIET=1 npm run dev
```

1. `waitForReady` (check `quiet: true` on `/health`)
2. `applyPreset({ name })` **or** `applyStyle(patch)` (persists for new takes)
3. Product under test visible on the selected display
4. `startRecording` → automate UI → `stopRecording`
5. Optional `setWebcam({ sourcePath })`
6. `exportStart({ outputPath, quality: "high" })` → `waitForExport`

### B) Capture elsewhere, polish unattended (best CI-adjacent path)

External tool (ffmpeg, Playwright record, etc.) writes `raw.mp4`, then:

```js
await api.exportPolish({
  inputPath: "C:\\\\takes\\\\raw.mp4",
  outputPath: "C:\\\\takes\\\\polished.mp4",
  presetName: "promo-dark", // or style: { background: { kind: "color", value: "#0b1220" } }
  format: "mp4",
  quality: "high",
  wait: true, // poll until done
});
```

Or CLI:

```bash
node scripts/automation-ctl.mjs polish --input C:\takes\raw.mp4 --out C:\takes\out.mp4 --preset promo-dark --wait
```

This opens media in a **hidden** editor (quiet mode), applies look, exports to `outputPath` (no save dialog).

### C) Open media only

```bash
node scripts/automation-ctl.mjs open --path C:\takes\raw.mp4
# then style / export-start as needed
```

### D) Reveal UI when debugging

```bash
node scripts/automation-ctl.mjs ui-show
node scripts/automation-ctl.mjs ui-hide
```

---

## 6. What agents should NOT do

- Assume automation is on without probing `/health`
- Expect **true headless** (no display) for record or export — use quiet mode on a real desktop/VM instead
- Bind or document LAN exposure of the automation port
- Depend on the marketplace website (local extensions work offline; Browse may fail on SSL)
- Ship redistributed binaries under the name **“Recordly”** without reading AGPL branding rules in `LICENSE.md` / `FORK.md`

---

## 7. Extensions (optional value)

Local extensions (Extensions → Open Directory) can register wallpapers, frames, cursor styles, and render hooks. See [`EXTENSIONS.md`](./EXTENSIONS.md). Marketplace is optional.

---

## 8. Build / verify

```bash
npm test
npx vitest --run electron/automation
```

Automation unit tests cover config parsing and style mapping without requiring a GUI session.

### Live dogfood (app must be running)

```bash
# terminal A
RECORDLY_AUTOMATION=1 RECORDLY_AUTOMATION_QUIET=1 npm run dev

# terminal B — generates a short H.264 test clip if needed is YOUR job;
# open media MUST be a valid browser-decodable mp4 (incomplete files fail)
npm run automation:dogfood -- --input .tmp/dogfood-input.mp4 --out .tmp/dogfood-polished.mp4
```

`scripts/dogfood-automation.mjs` exercises: health, mode, sources, style, media open, polish export, short record start/stop.

---

## 9. Attribution

This project is a modified version of Recordly (AGPLv3). Network use of modified versions requires corresponding source. Do not remove license notices. See `FORK.md`.
