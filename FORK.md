# Fork notes (automation-capable Recordly)

This tree started as a clone of [webadderallorg/Recordly](https://github.com/webadderallorg/Recordly).

## License (important)

- **LICENSE.md** is **AGPLv3** (authoritative).
- `CONTRIBUTING.md` currently says “MIT” — treat that as stale wording; follow **AGPLv3**.
- **Reciprocal terms:** if you modify this code and provide it as a network service, you must offer corresponding source under AGPLv3.
- **Branding:** you **cannot** use the name **“Recordly”** or upstream branding for a redistributed product. Attribute Recordly in the UI and repo if you ship a derived app.
- Attribution: Recordly itself notes roots in OpenScreen (Siddharth Vaddem, 2025). Keep LICENSE notices intact.

## Upstream contribution stance

- README: **“Accepting PRs.”**
- CONTRIBUTING: standard fork → branch → PR flow.
- Valued areas listed: export optimisations, Linux native recording, wallpapers, extensions.

**Automation HTTP API** is useful for agents/CI but may be out of scope for their GUI product. Default plan:

1. Keep the control plane **opt-in** and documented (`docs/AUTOMATION.md`).
2. Ship it in a **public fork** under AGPL (rename product if you redistribute binaries).
3. Optionally open an upstream issue/PR *later* if they want it — not required for our use.

## What this fork adds (agnostic)

| Piece | Purpose |
|-------|---------|
| `electron/automation/*` | Localhost control plane: record, **style**, **presets**, **export**, webcam |
| `docs/AUTOMATION.md` | Client contract |
| Renderer automation hooks | HUD record + editor style/presets/export |
| `config/automation-presets/` | Example style JSON agents can POST |

Nothing here hard-codes a single product under test. Integrators (demo harnesses, CI, other apps) live **outside** this repo and only speak the HTTP API / `agent/client.mjs`.

### Control surface priorities

1. **Presets** — reuse the in-app Presets dropdown store (tune once, apply by name).  
2. **Style API** — background (image/video/color/gradient), cursor, frame, padding, shadow.  
3. **Export API** — format/quality/encoding + start with optional `outputPath` (no dialog).  
4. **Webcam** — file path overlay now; live OBS Virtual Cam later.  
5. **Extensions** — local packs for brand frames/wallpapers; marketplace optional.

## Suggested public fork checklist

- [ ] Rename `productName` / app id if shipping binaries (AGPL branding rule)
- [ ] Keep LICENSE.md + attribution visible
- [ ] Publish source of any network-hosted derivative
- [ ] Document `RECORDLY_AUTOMATION=1` for integrators
- [ ] Do not commit private tokens or operator data

## Using with demo harnesses

Typical pipeline:

1. Launch automation-enabled build (`RECORDLY_AUTOMATION=1`).
2. Agent starts recording via `POST /recording/start`.
3. Agent drives the product under test on the real desktop.
4. Agent stops via `POST /recording/stop`.
5. Human or later script opens the take in the editor for auto-zoom / frame / export.

Raw capture without auto-zoom polish can still use ffmpeg; Recordly remains the **polish** step when preferred.
