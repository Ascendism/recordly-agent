#!/usr/bin/env node
/**
 * End-to-end automation dogfood (requires app running with RECORDLY_AUTOMATION=1).
 *
 *   node scripts/dogfood-automation.mjs --input path\to\raw.mp4 --out path\to\out.mp4
 */
import fs from "node:fs";
import path from "node:path";

const port = Number(process.env.RECORDLY_AUTOMATION_PORT || 17834);
const base = `http://127.0.0.1:${port}`;

function arg(name) {
	const i = process.argv.indexOf(name);
	return i >= 0 ? process.argv[i + 1] : null;
}

async function api(method, p, body) {
	const res = await fetch(`${base}${p}`, {
		method,
		headers: body ? { "Content-Type": "application/json", Accept: "application/json" } : { Accept: "application/json" },
		body: body ? JSON.stringify(body) : undefined,
	});
	const json = await res.json().catch(() => ({}));
	return { status: res.status, ok: res.ok, body: json };
}

function log(step, data) {
	console.log(`\n== ${step} ==`);
	console.log(JSON.stringify(data, null, 2));
}

const input =
	arg("--input") ||
	process.env.DOGFOOD_INPUT ||
	path.resolve(process.cwd(), ".tmp/dogfood-input.mp4");
const out =
	arg("--out") ||
	path.resolve(process.cwd(), ".tmp/dogfood-polished.mp4");

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.mkdirSync(path.dirname(input), { recursive: true });

const results = { steps: [] };

// 1 health
let r = await api("GET", "/health");
log("health", r);
results.steps.push({ step: "health", ok: r.ok && r.body?.ok, quiet: r.body?.quiet });
if (!r.ok) process.exit(1);

// 2 mode
r = await api("GET", "/mode");
log("mode", r);
results.steps.push({ step: "mode", ok: r.ok, quiet: r.body?.quiet });

// 3 sources
r = await api("GET", "/sources");
log("sources", r);
results.steps.push({ step: "sources", ok: r.ok, count: r.body?.sources?.length });

// 4 select primary
r = await api("POST", "/sources/select-primary");
log("select-primary", r);
results.steps.push({ step: "select-primary", ok: r.ok });

// 5 style
r = await api("POST", "/style", {
	background: { kind: "color", value: "#0b1220" },
	shadowIntensity: 0.55,
	borderRadius: 24,
	padding: 48,
	cursor: { show: true, style: "tahoe", size: 3, clickEffect: "ripple" },
	export: { format: "mp4", quality: "high", encodingMode: "balanced" },
});
log("style", r);
results.steps.push({ step: "style", ok: r.ok && r.body?.ok });

// 6 open media
if (!fs.existsSync(input)) {
	console.error("Input missing:", input);
	process.exit(2);
}
r = await api("POST", "/media/open", { path: input, wait: true, timeoutMs: 60_000 });
log("media/open", r);
results.steps.push({ step: "media/open", ok: r.ok && r.body?.ok, media: r.body?.media });
if (!r.ok || !r.body?.ok) {
	console.error("media open failed");
	process.exit(1);
}

// 7 polish without server-side wait (poll client-side)
r = await api("POST", "/export/polish", {
	inputPath: input,
	outputPath: out,
	format: "mp4",
	quality: "high",
	encodingMode: "balanced",
	wait: false,
	settleMs: 2000,
});
log("export/polish queued", r);
results.steps.push({ step: "export/polish-queue", ok: r.ok && r.body?.ok });

// 8 poll export
const start = Date.now();
let final = null;
while (Date.now() - start < 12 * 60_000) {
	const st = await api("GET", "/export");
	const phase = st.body?.state?.phase;
	process.stdout.write(`\rexport phase=${phase} ${Math.round((Date.now() - start) / 1000)}s   `);
	if (phase === "done" || phase === "error" || phase === "canceled") {
		final = st;
		break;
	}
	await new Promise((res) => setTimeout(res, 1000));
}
console.log("");
log("export final", final);
const phase = final?.body?.state?.phase;
const outExists = fs.existsSync(out);
const outSize = outExists ? fs.statSync(out).size : 0;
results.steps.push({
	step: "export",
	ok: phase === "done" && outExists && outSize > 1000,
	phase,
	out,
	outSize,
});

// 9 recording start/stop smoke (short)
r = await api("POST", "/recording/start");
log("recording/start", r);
results.steps.push({ step: "recording/start", ok: r.ok });
await new Promise((res) => setTimeout(res, 1500));
r = await api("POST", "/recording/stop");
log("recording/stop", r);
results.steps.push({ step: "recording/stop", ok: r.ok });

const failed = results.steps.filter((s) => !s.ok);
console.log("\n========== DOGFOOD SUMMARY ==========");
console.log(JSON.stringify(results, null, 2));
console.log(failed.length === 0 ? "ALL STEPS OK" : `FAILED: ${failed.map((f) => f.step).join(", ")}`);
process.exit(failed.length === 0 ? 0 : 1);
