# Recordly Automation API (opt-in)

Localhost HTTP control plane so **agents, CI, and demo harnesses** can drive Recordly end-to-end:

1. **Record** (HUD start/stop)  
2. **Style** the editor (background image/video/color/gradient, cursor, frame, padding, shadow…)  
3. **Presets** — same store as the in-app **Presets** dropdown  
4. **Export** settings + start (optional forced output path)  
5. **Webcam** talking-head file overlay (live OBS Virtual Cam later)

**Off by default.** Agnostic — not Cortex-specific.

## Enable

```bash
RECORDLY_AUTOMATION=1
# optional
RECORDLY_AUTOMATION_PORT=17834
RECORDLY_AUTOMATION_TOKEN=dev-only-token

# argv
--automation
--automation-port=17834
--automation-token=dev-only-token
```

Default: **`http://127.0.0.1:17834`**

### Quiet / unattended UI

```bash
RECORDLY_AUTOMATION=1
RECORDLY_AUTOMATION_QUIET=1   # or --automation-quiet
```

Windows stay **created but hidden**. Recording + export still need a real desktop/GPU session (not true headless). Toggle visibility: `POST /ui/show` | `POST /ui/hide`.

### Unattended polish (ffmpeg → polish → out.mp4)

```http
POST /export/polish
{
  "inputPath": "C:\\takes\\raw.mp4",
  "outputPath": "C:\\takes\\polished.mp4",
  "presetName": "promo-dark",
  "format": "mp4",
  "quality": "high",
  "wait": false
}
```

Prefer `wait: false` and poll `GET /export` (long HTTP waits can hit client timeouts).  
Also: `POST /media/open` `{ "path": "…" }` then `POST /export/start`.

**Media requirement:** input must be a **valid, browser-decodable** video (e.g. H.264 + AAC with a complete `moov` atom). Incomplete/corrupt captures fail with `preview_not_ready` / “format not supported”.

## Auth

If a token is set, send `Authorization: Bearer <token>` or `X-Recordly-Token: <token>`.  
`GET /health` stays open for probes.

---

## Endpoints

### Health & status

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `GET` | `/health` | no | Liveness, version, recording, export phase, `quiet`, surfaces |
| `GET` | `/status` | yes* | Full capture + export + media + selected source |
| `GET` | `/mode` | yes* | `{ quiet, headless: false, … }` |
| `POST` | `/ui/show` | yes* | Show windows (debug) |
| `POST` | `/ui/hide` | yes* | Hide windows |

### Media (editor open for polish)

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/media` | `{ ready, path, kind, error }` |
| `POST` | `/media/open` | `{ path, kind?, wait? }` — open video/project |
| `POST` | `/export/polish` | open + style/preset + export to `outputPath` |

### Recording (HUD)

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/sources` | List screens |
| `POST` | `/sources/select-primary` | Pick primary/first screen |
| `POST` | `/sources/select` | `{ id }` / `{ index }` / `{ name }` |
| `POST` | `/recording/start` | Start (skips countdown; auto-selects source) |
| `POST` | `/recording/stop` | Stop (same path as tray) |
| `POST` | `/recording/toggle` | Toggle |

### Style (post-record editor)

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/style` | Persisted default preferences |
| `GET` | `/style/catalog` | Wallpapers, gradients, cursor styles, webcam/extension notes |
| `GET` | `/style/surface` | Machine-readable capability map + examples |
| `POST`/`PATCH` | `/style` | Apply style patch (`persist` + `apply`, both default true) |

**Friendly body examples:**

```json
{
  "background": { "kind": "image", "value": "tahoe-light" },
  "shadowIntensity": 0.55,
  "backgroundBlur": 0,
  "borderRadius": 28,
  "padding": 48,
  "cursor": {
    "show": true,
    "style": "tahoe",
    "size": 3.2,
    "smoothing": 0.67,
    "sway": 0.35,
    "clickEffect": "ripple",
    "clickEffectColor": "#2563EB"
  },
  "frame": null,
  "aspectRatio": "16:9"
}
```

```json
{ "background": { "kind": "color", "value": "#0b1220" } }
```

```json
{ "background": { "kind": "gradient", "gradientIndex": 3 } }
```

```json
{ "background": { "kind": "video", "value": "/wallpapers/wispysky.mp4" } }
```

Flat Recordly field names (`wallpaper`, `cursorStyle`, `showCursor`, …) are also accepted.

### Presets (native GUI Presets)

Uses **`recordly.editor.presets`** — the same list as **Presets → Save current preset as**.

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/presets` | List `{ id, name, … }` |
| `POST` | `/presets/apply` | `{ "id" }` or `{ "name": "promo-dark" }` |
| `POST` | `/presets/save` | `{ "name": "promo-dark" }` — captures **current editor** look |
| `POST` | `/presets/delete` | `{ "id" }` |

**Recommended workflow**

1. Human tunes one take in the GUI (background, cursor, frame, export defaults).  
2. Save as a named preset in the UI **or** `POST /presets/save`.  
3. Agents apply with `POST /presets/apply { "name": "…" }` before/after every automated take.

### Export

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/export` | Current settings + export state |
| `POST`/`PATCH` | `/export/settings` | Set format/quality/encoding without exporting |
| `POST` | `/export/start` | Apply optional settings + start export |
| `POST` | `/export/cancel` | Cancel in-flight export |

**Start body:**

```json
{
  "format": "mp4",
  "quality": "high",
  "encodingMode": "balanced",
  "backendPreference": "auto",
  "pipelineModel": "modern",
  "mp4FrameRate": 30,
  "outputPath": "C:\\\\out\\\\demo.mp4"
}
```

- With **`outputPath`**: save dialog is skipped (writes that path).  
- Without: editor may open the normal save dialog.  
- Poll `GET /export` or `GET /status` for `export.phase`: `idle | running | done | error | canceled`.

Export settings can also ride on `POST /style` via nested `"export": { … }`.

### Webcam (partial)

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/webcam` | File-based talking-head overlay |

```json
{
  "enabled": true,
  "sourcePath": "C:\\\\recordings\\\\obs-talking-head.mp4",
  "positionPreset": "bottom-right",
  "size": 36,
  "timeOffsetMs": 0,
  "mirror": true,
  "reactToZoom": true
}
```

**Now:** path to a matching video (OBS recording of you explaining, etc.) synced onto the take.  
**Later:** live OBS Virtual Cam / device id at record time (stubbed in catalog; not deferred from the plan).

---

## Extensions

Marketplace **Browse** can fail (SSL/Cloudflare 525) without affecting local work.

| Value | How |
|-------|-----|
| Brand wallpapers / frames | Local extension `registerWallpaper` / `registerFrame` |
| Cursor styles / click FX | `registerCursorStyle` / `registerCursorEffect` |
| Watermarks / end cards | `registerRenderHook` on export |
| Custom settings UI | `registerSettingsPanel` |

Install via **Extensions → Open Directory** (`userData/extensions`). See `EXTENSIONS.md`.  
Marketplace is optional; build what you need as local packs.

---

## Example agent flow

```bash
# 0) Launch app with RECORDLY_AUTOMATION=1

curl -s http://127.0.0.1:17834/health

# 1) Look: either apply a saved preset…
curl -s -X POST http://127.0.0.1:17834/presets/apply \
  -H "Content-Type: application/json" \
  -d "{\"name\":\"promo-dark\"}"

# …or set style explicitly
curl -s -X POST http://127.0.0.1:17834/style \
  -H "Content-Type: application/json" \
  -d "{\"background\":{\"kind\":\"image\",\"value\":\"tahoe-light\"},\"cursor\":{\"style\":\"tahoe\",\"size\":3}}"

# 2) Record while Playwright drives the product UI
curl -s -X POST http://127.0.0.1:17834/recording/start
# … automation …
curl -s -X POST http://127.0.0.1:17834/recording/stop

# 3) Optional talking-head file
curl -s -X POST http://127.0.0.1:17834/webcam \
  -H "Content-Type: application/json" \
  -d "{\"sourcePath\":\"C:\\\\tmp\\\\obs.mp4\",\"positionPreset\":\"bottom-right\"}"

# 4) Export
curl -s -X POST http://127.0.0.1:17834/export/start \
  -H "Content-Type: application/json" \
  -d "{\"format\":\"mp4\",\"quality\":\"high\",\"outputPath\":\"C:\\\\out\\\\clip.mp4\"}"

curl -s http://127.0.0.1:17834/export
```

CLI helper: `node scripts/automation-ctl.mjs <cmd>` (`health`, `start`, `stop`, `status`, `style`, `presets`, `export`, …).

---

## Security

| Control | Behavior |
|---------|----------|
| Bind | `127.0.0.1` only |
| Default | Disabled |
| Token | Optional |
| Capture | OS permission + selected source |

Do not tunnel this port.

## Upstream / fork

Fork-first surface; see `FORK.md` (AGPL, branding). Upstream may accept a PR later — not required.
