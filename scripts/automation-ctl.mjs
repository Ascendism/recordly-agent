#!/usr/bin/env node
/**
 * Tiny CLI client for the opt-in Recordly Automation API.
 *
 *   node scripts/automation-ctl.mjs health
 *   node scripts/automation-ctl.mjs start|stop|status
 *   node scripts/automation-ctl.mjs style --file preset.json
 *   node scripts/automation-ctl.mjs presets
 *   node scripts/automation-ctl.mjs apply-preset --name promo-dark
 *   node scripts/automation-ctl.mjs export-start --out C:\out\demo.mp4 --format mp4
 *
 * Env: RECORDLY_AUTOMATION_PORT (default 17834), RECORDLY_AUTOMATION_TOKEN
 */

import fs from "node:fs";

const port = Number(process.env.RECORDLY_AUTOMATION_PORT || 17834);
const token = (process.env.RECORDLY_AUTOMATION_TOKEN || "").trim();
const base = `http://127.0.0.1:${port}`;
const cmd = (process.argv[2] || "health").toLowerCase();

function arg(name) {
	const i = process.argv.indexOf(name);
	if (i < 0) return null;
	return process.argv[i + 1] != null ? String(process.argv[i + 1]) : null;
}

function flag(name) {
	return process.argv.includes(name);
}

async function request(method, pathName, body, { auth = true, timeoutMs = 120_000 } = {}) {
	const headers = { Accept: "application/json" };
	if (auth && token) headers.Authorization = `Bearer ${token}`;
	let payload;
	if (body != null) {
		headers["Content-Type"] = "application/json";
		payload = JSON.stringify(body);
	}
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const res = await fetch(`${base}${pathName}`, {
			method,
			headers,
			body: payload,
			signal: controller.signal,
		});
		const text = await res.text();
		let json;
		try {
			json = JSON.parse(text);
		} catch {
			json = text;
		}
		console.log(JSON.stringify({ status: res.status, body: json }, null, 2));
		process.exit(res.ok ? 0 : 1);
	} catch (err) {
		console.error(
			JSON.stringify(
				{
					status: 0,
					error: String(err && err.message ? err.message : err),
					path: pathName,
				},
				null,
				2,
			),
		);
		process.exit(1);
	} finally {
		clearTimeout(timer);
	}
}

const map = {
	health: () => request("GET", "/health", null, { auth: false }),
	status: () => request("GET", "/status"),
	sources: () => request("GET", "/sources"),
	"select-primary": () => request("POST", "/sources/select-primary"),
	start: () => request("POST", "/recording/start"),
	stop: () => request("POST", "/recording/stop"),
	toggle: () => request("POST", "/recording/toggle"),
	style: async () => {
		const file = arg("--file");
		if (file) {
			const body = JSON.parse(fs.readFileSync(file, "utf8"));
			return request("POST", "/style", body);
		}
		return request("GET", "/style");
	},
	catalog: () => request("GET", "/style/catalog"),
	surface: () => request("GET", "/style/surface"),
	presets: () => request("GET", "/presets"),
	"apply-preset": () =>
		request("POST", "/presets/apply", {
			id: arg("--id") || undefined,
			name: arg("--name") || undefined,
		}),
	"save-preset": () =>
		request("POST", "/presets/save", { name: arg("--name") || "automation-preset" }),
	webcam: async () => {
		const sourcePath = arg("--path");
		if (!sourcePath) {
			console.error("Usage: webcam --path <video-file>");
			process.exit(2);
		}
		return request("POST", "/webcam", {
			sourcePath,
			enabled: true,
			positionPreset: arg("--position") || "bottom-right",
			size: arg("--size") ? Number(arg("--size")) : 36,
		});
	},
	export: () => request("GET", "/export"),
	"export-settings": async () => {
		const body = {
			format: arg("--format") || "mp4",
			quality: arg("--quality") || "high",
			encodingMode: arg("--encoding") || "balanced",
		};
		return request("POST", "/export/settings", body);
	},
	"export-start": async () => {
		const body = {
			format: arg("--format") || "mp4",
			quality: arg("--quality") || "high",
			encodingMode: arg("--encoding") || "balanced",
			outputPath: arg("--out") || arg("--output") || undefined,
		};
		return request("POST", "/export/start", body);
	},
	"export-cancel": () => request("POST", "/export/cancel"),
	mode: () => request("GET", "/mode"),
	"ui-show": () => request("POST", "/ui/show"),
	"ui-hide": () => request("POST", "/ui/hide"),
	media: () => request("GET", "/media"),
	open: async () => {
		const p = arg("--path") || arg("--input");
		if (!p) {
			console.error("Usage: open --path <video-or-project>");
			process.exit(2);
		}
		return request("POST", "/media/open", {
			path: p,
			kind: arg("--kind") || "auto",
			wait: !flag("--no-wait"),
		});
	},
	polish: async () => {
		const inputPath = arg("--input") || arg("--path");
		const outputPath = arg("--out") || arg("--output");
		if (!inputPath || !outputPath) {
			console.error("Usage: polish --input <in.mp4> --out <out.mp4> [--preset name]");
			process.exit(2);
		}
		const wait = flag("--wait");
		// When wait=true the server holds the connection until export finishes.
		return request(
			"POST",
			"/export/polish",
			{
				inputPath,
				outputPath,
				presetName: arg("--preset") || undefined,
				format: arg("--format") || "mp4",
				quality: arg("--quality") || "high",
				encodingMode: arg("--encoding") || "balanced",
				wait,
			},
			{ timeoutMs: wait ? 15 * 60_000 : 120_000 },
		);
	},
};

const run = map[cmd];
if (!run) {
	console.error(`Unknown command: ${cmd}`);
	console.error(`Commands: ${Object.keys(map).join(", ")}`);
	process.exit(2);
}
await run();
