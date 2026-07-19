# Agent helpers

Programmatic and shell helpers for the opt-in automation HTTP API.

| File | Use |
|------|-----|
| [`client.mjs`](./client.mjs) | `createClient()`, `withRecordingSession()` |
| [`../scripts/automation-ctl.mjs`](../scripts/automation-ctl.mjs) | CLI |
| [`../AGENTS.md`](../AGENTS.md) | Normative agent instructions |
| [`../docs/AUTOMATION.md`](../docs/AUTOMATION.md) | Full endpoint contract |

```js
import { createClient } from "../agent/client.mjs";

const api = createClient();
await api.waitForReady();
await api.startRecording();
// …
await api.stopRecording();
```
