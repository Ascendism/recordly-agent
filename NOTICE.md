# NOTICE

This repository is a **modified fork** of **Recordly**.

- Upstream project: https://github.com/webadderallorg/Recordly  
- Upstream license: GNU Affero General Public License v3.0 (see `LICENSE.md`)  
- Recordly notes roots in the OpenScreen project (Siddharth Vaddem, 2025).

## Modifications in this fork

This fork adds an **opt-in localhost HTTP automation API** and agent helpers so other software (agents, CI, demo harnesses) can:

- start/stop recording  
- apply editor style / presets  
- drive export settings and export start  
- attach a talking-head video file (webcam overlay)

See `AGENTS.md`, `docs/AUTOMATION.md`, and `electron/automation/`.

## Branding

Upstream AGPL terms restrict use of the **“Recordly”** name and branding for redistributed products. This source tree retains the name for attribution and continuity with upstream code. If you ship binaries or a SaaS derived from this work, rename the product and keep attribution per `LICENSE.md` and `FORK.md`.

## Network use

If you modify this software and provide it as a network service, AGPLv3 requires you to offer corresponding source to users of that service.
