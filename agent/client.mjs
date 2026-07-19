/**
 * Zero-dependency HTTP client for the opt-in Recordly Agent Automation API.
 *
 * Works from Node 18+ (global fetch). No product-specific coupling.
 *
 *   import { createClient, withRecordingSession } from './agent/client.mjs';
 *
 * Env defaults:
 *   RECORDLY_AUTOMATION_URL | RECORDLY_AUTOMATION_PORT
 *   RECORDLY_AUTOMATION_TOKEN
 */

const DEFAULT_PORT = 17834;

/**
 * @typedef {object} ClientOptions
 * @property {string} [baseUrl]
 * @property {number} [port]
 * @property {string|null} [token]
 * @property {typeof fetch} [fetchImpl]
 */

/**
 * @param {ClientOptions} [opts]
 */
export function resolveBaseUrl(opts = {}) {
	if (opts.baseUrl) return String(opts.baseUrl).replace(/\/$/, "");
	if (process.env.RECORDLY_AUTOMATION_URL) {
		return String(process.env.RECORDLY_AUTOMATION_URL).replace(/\/$/, "");
	}
	const port = Number(opts.port || process.env.RECORDLY_AUTOMATION_PORT || DEFAULT_PORT);
	return `http://127.0.0.1:${port}`;
}

/**
 * @param {ClientOptions} [opts]
 */
export function resolveToken(opts = {}) {
	const t = opts.token ?? process.env.RECORDLY_AUTOMATION_TOKEN ?? "";
	return String(t).trim() || null;
}

/**
 * @param {ClientOptions} [opts]
 */
export function createClient(opts = {}) {
	const baseUrl = resolveBaseUrl(opts);
	const token = resolveToken(opts);
	const fetchImpl = opts.fetchImpl || globalThis.fetch;
	if (typeof fetchImpl !== "function") {
		throw new Error("fetch is not available; use Node 18+ or pass fetchImpl");
	}

	/**
	 * @param {string} method
	 * @param {string} pathName
	 * @param {{ body?: unknown, auth?: boolean }} [reqOpts]
	 */
	async function request(method, pathName, reqOpts = {}) {
		const headers = { Accept: "application/json" };
		if (reqOpts.auth !== false && token) {
			headers.Authorization = `Bearer ${token}`;
		}
		let body;
		if (reqOpts.body !== undefined) {
			headers["Content-Type"] = "application/json";
			body = JSON.stringify(reqOpts.body);
		}
		const res = await fetchImpl(`${baseUrl}${pathName}`, { method, headers, body });
		const text = await res.text();
		let json = null;
		try {
			json = text ? JSON.parse(text) : null;
		} catch {
			json = { raw: text };
		}
		return {
			ok: res.ok,
			status: res.status,
			baseUrl,
			body: json,
		};
	}

	return {
		baseUrl,
		token,

		/** @param {{ auth?: boolean }} [o] */
		health(o = {}) {
			return request("GET", "/health", { auth: false, ...o });
		},
		status() {
			return request("GET", "/status");
		},
		sources() {
			return request("GET", "/sources");
		},
		selectPrimary() {
			return request("POST", "/sources/select-primary");
		},
		/** @param {{ id?: string, name?: string, index?: number }} query */
		selectSource(query) {
			return request("POST", "/sources/select", { body: query });
		},
		/** @param {{ skipCountdown?: boolean, ensureSource?: boolean }} [body] */
		startRecording(body = {}) {
			return request("POST", "/recording/start", {
				body: { skipCountdown: true, ensureSource: true, ...body },
			});
		},
		stopRecording() {
			return request("POST", "/recording/stop");
		},
		toggleRecording(body = {}) {
			return request("POST", "/recording/toggle", { body });
		},

		getStyle() {
			return request("GET", "/style");
		},
		styleCatalog() {
			return request("GET", "/style/catalog");
		},
		styleSurface() {
			return request("GET", "/style/surface");
		},
		/** @param {Record<string, unknown>} styleBody */
		applyStyle(styleBody) {
			return request("POST", "/style", { body: styleBody });
		},

		listPresets() {
			return request("GET", "/presets");
		},
		/** @param {{ id?: string, name?: string }} query */
		applyPreset(query) {
			return request("POST", "/presets/apply", { body: query });
		},
		/** @param {string} name */
		savePreset(name) {
			return request("POST", "/presets/save", { body: { name } });
		},
		/** @param {string} id */
		deletePreset(id) {
			return request("POST", "/presets/delete", { body: { id } });
		},

		/** @param {Record<string, unknown>} webcamBody */
		setWebcam(webcamBody) {
			return request("POST", "/webcam", { body: webcamBody });
		},

		exportStatus() {
			return request("GET", "/export");
		},
		/** @param {Record<string, unknown>} settings */
		exportSettings(settings) {
			return request("POST", "/export/settings", { body: settings });
		},
		/** @param {Record<string, unknown>} settings */
		exportStart(settings) {
			return request("POST", "/export/start", { body: settings });
		},
		exportCancel() {
			return request("POST", "/export/cancel");
		},

		mode() {
			return request("GET", "/mode");
		},
		showUi() {
			return request("POST", "/ui/show");
		},
		hideUi() {
			return request("POST", "/ui/hide");
		},
		mediaStatus() {
			return request("GET", "/media");
		},
		/**
		 * Open a video or .recordly project in the editor (for polish/export).
		 * @param {string| { path: string, kind?: string, wait?: boolean, timeoutMs?: number }} pathOrOpts
		 */
		openMedia(pathOrOpts) {
			const body =
				typeof pathOrOpts === "string"
					? { path: pathOrOpts, wait: true }
					: { wait: true, ...pathOrOpts };
			return request("POST", "/media/open", { body });
		},
		/**
		 * Open input → optional preset/style → export to outputPath (unattended polish).
		 * @param {{
		 *   inputPath: string,
		 *   outputPath: string,
		 *   presetName?: string,
		 *   presetId?: string,
		 *   style?: Record<string, unknown>,
		 *   format?: string,
		 *   quality?: string,
		 *   encodingMode?: string,
		 *   wait?: boolean,
		 *   timeoutMs?: number,
		 * }} body
		 */
		exportPolish(body) {
			return request("POST", "/export/polish", { body });
		},

		/**
		 * Poll /health until ok or timeout.
		 * @param {{ timeoutMs?: number, intervalMs?: number }} [o]
		 */
		async waitForReady(o = {}) {
			const timeoutMs = o.timeoutMs ?? 15_000;
			const intervalMs = o.intervalMs ?? 250;
			const start = Date.now();
			let last = null;
			while (Date.now() - start < timeoutMs) {
				try {
					last = await this.health();
					if (last.ok && last.body && last.body.ok) {
						return { ok: true, ready: true, ...last, waitedMs: Date.now() - start };
					}
				} catch (err) {
					last = { ok: false, error: String(err && err.message ? err.message : err) };
				}
				await sleep(intervalMs);
			}
			return {
				ok: false,
				ready: false,
				error: "automation_not_ready",
				last,
				baseUrl,
				waitedMs: Date.now() - start,
			};
		},

		/**
		 * Poll export until terminal phase.
		 * @param {{ timeoutMs?: number, intervalMs?: number }} [o]
		 */
		async waitForExport(o = {}) {
			const timeoutMs = o.timeoutMs ?? 10 * 60_000;
			const intervalMs = o.intervalMs ?? 500;
			const start = Date.now();
			let last = null;
			while (Date.now() - start < timeoutMs) {
				last = await this.exportStatus();
				const phase =
					last.body?.state?.phase ||
					last.body?.exportState?.phase ||
					last.body?.export?.phase ||
					last.body?.phase;
				if (phase === "done" || phase === "error" || phase === "canceled") {
					return {
						ok: phase === "done",
						phase,
						...last,
						waitedMs: Date.now() - start,
					};
				}
				// Also accept nested status
				const rec = await this.status();
				const p2 =
					rec.body?.exportState?.phase ||
					rec.body?.export?.phase;
				if (p2 === "done" || p2 === "error" || p2 === "canceled") {
					return {
						ok: p2 === "done",
						phase: p2,
						...rec,
						waitedMs: Date.now() - start,
					};
				}
				await sleep(intervalMs);
			}
			return {
				ok: false,
				phase: "timeout",
				error: "export_timeout",
				last,
				waitedMs: Date.now() - start,
			};
		},
	};
}

/**
 * Record while running `fn`. Optionally apply style/preset first and export after.
 *
 * @param {ReturnType<typeof createClient>} api
 * @param {() => Promise<unknown>} fn
 * @param {{
 *   style?: Record<string, unknown>,
 *   presetName?: string,
 *   presetId?: string,
 *   settleMs?: number,
 *   finalizeMs?: number,
 *   export?: Record<string, unknown> | false,
 *   webcam?: Record<string, unknown>,
 * }} [opts]
 */
export async function withRecordingSession(api, fn, opts = {}) {
	if (opts.presetName || opts.presetId) {
		await api.applyPreset({
			name: opts.presetName,
			id: opts.presetId,
		});
	} else if (opts.style) {
		await api.applyStyle(opts.style);
	}

	const started = await api.startRecording();
	if (!started.ok && !started.body?.alreadyRecording) {
		return { ok: false, stage: "start", started };
	}

	await sleep(opts.settleMs ?? 600);

	let result;
	let runError = null;
	try {
		result = await fn();
	} catch (err) {
		runError = err;
	}

	const stopped = await api.stopRecording();
	await sleep(opts.finalizeMs ?? 1200);

	if (opts.webcam) {
		await api.setWebcam(opts.webcam);
	}

	let exported = null;
	if (opts.export && !runError) {
		const startExp = await api.exportStart(opts.export);
		if (startExp.ok) {
			exported = await api.waitForExport({
				timeoutMs: opts.exportTimeoutMs ?? 10 * 60_000,
			});
		} else {
			exported = { ok: false, stage: "export_start", startExp };
		}
	}

	if (runError) {
		return {
			ok: false,
			error: String(runError && runError.message ? runError.message : runError),
			started,
			stopped,
			exported,
		};
	}

	return {
		ok: true,
		started,
		stopped,
		exported,
		result,
	};
}

function sleep(ms) {
	return new Promise((r) => setTimeout(r, ms));
}

export default createClient;
