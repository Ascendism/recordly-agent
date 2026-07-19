/**
 * Localhost-only HTTP automation API for headless / agent-driven control.
 *
 * Surfaces:
 *   - Recording start/stop (HUD)
 *   - Editor style (background, cursor, frame, padding…)
 *   - Native editor Presets (same as GUI Presets dropdown)
 *   - Export settings + start/cancel
 *   - Webcam file overlay (live OBS device later)
 *
 * Opt-in, 127.0.0.1 only. See docs/AUTOMATION.md
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { desktopCapturer, app, BrowserWindow } from "electron";
import type { AutomationConfig } from "./config";
import {
	selectedSource,
	setSelectedSource,
	nativeScreenRecordingActive,
	windowsNativeCaptureActive,
	ffmpegScreenRecordingActive,
	currentVideoPath,
} from "../ipc/state";
import type { SelectedSource } from "../ipc/types";
import {
	buildStyleCatalog,
	describeStyleSurface,
	exportSettingsToFlatPatch,
	findPreset,
	loadPersistedEditorPreferences,
	loadPersistedEditorPresets,
	persistEditorPreferencesPatch,
	styleInputToFlatPatch,
	type AutomationEditorCommand,
	type ExportSettingsPatch,
	type ExportStartRequest,
	type StylePatchInput,
} from "./style";

export type AutomationRecordingState = {
	recording: boolean;
	sourceName: string;
	updatedAtMs: number;
};

export type AutomationExportState = {
	phase: "idle" | "running" | "done" | "error" | "canceled";
	message?: string;
	outputPath?: string | null;
	updatedAtMs: number;
};

export type AutomationMediaState = {
	ready: boolean;
	path: string | null;
	kind: "video" | "project" | null;
	error?: string | null;
	updatedAtMs: number;
};

export type AutomationDeps = {
	getConfig: () => AutomationConfig;
	getRecordingState: () => AutomationRecordingState;
	getExportState: () => AutomationExportState;
	getMediaState: () => AutomationMediaState;
	setExportState: (next: Partial<AutomationExportState>) => void;
	setMediaState: (next: Partial<AutomationMediaState>) => void;
	broadcastRecordingCommand: (payload: {
		action: "start" | "stop" | "toggle";
		skipCountdown?: boolean;
	}) => void;
	broadcastEditorCommand: (payload: AutomationEditorCommand) => void;
	/** Create/load HUD (hidden when quiet). */
	ensureHud?: () => Promise<unknown>;
	/** Create/load editor (hidden when quiet). */
	ensureEditor?: () => Promise<unknown>;
	focusHud?: () => void;
	focusEditor?: () => void;
	setUiVisible?: (visible: boolean) => void;
};

function sleep(ms: number) {
	return new Promise((r) => setTimeout(r, ms));
}

function guessMediaKind(filePath: string): "video" | "project" {
	const lower = filePath.toLowerCase();
	if (lower.endsWith(".recordly") || lower.endsWith(".openscreen") || lower.endsWith(".json")) {
		return "project";
	}
	return "video";
}

async function waitForMediaReady(
	deps: AutomationDeps,
	expectedPath: string | null,
	timeoutMs = 30_000,
): Promise<AutomationMediaState> {
	const start = Date.now();
	while (Date.now() - start < timeoutMs) {
		const state = deps.getMediaState();
		if (state.error) return state;
		if (state.ready) {
			if (!expectedPath) return state;
			const a = (state.path || "").replace(/\\/g, "/").toLowerCase();
			const b = expectedPath.replace(/\\/g, "/").toLowerCase();
			if (a === b || a.endsWith(b) || b.endsWith(a)) return state;
			// ready with some path after open — accept if path set
			if (state.path) return state;
		}
		await sleep(200);
	}
	return {
		ready: false,
		path: expectedPath,
		kind: null,
		error: "media_ready_timeout",
		updatedAtMs: Date.now(),
	};
}

let server: Server | null = null;
let serverBaseUrl: string | null = null;

function sendJson(res: ServerResponse, status: number, body: unknown) {
	const payload = JSON.stringify(body);
	res.writeHead(status, {
		"Content-Type": "application/json; charset=utf-8",
		"Cache-Control": "no-store",
		"Access-Control-Allow-Origin": "*",
		"Access-Control-Allow-Methods": "GET, POST, OPTIONS, PATCH",
		"Access-Control-Allow-Headers": "Content-Type, Authorization, X-Recordly-Token",
	});
	res.end(payload);
}

function readBody(req: IncomingMessage, limit = 256 * 1024): Promise<string> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		let size = 0;
		req.on("data", (chunk: Buffer) => {
			size += chunk.length;
			if (size > limit) {
				reject(new Error("body_too_large"));
				req.destroy();
				return;
			}
			chunks.push(chunk);
		});
		req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
		req.on("error", reject);
	});
}

async function parseJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
	const raw = await readBody(req);
	if (!raw.trim()) return {};
	try {
		const parsed = JSON.parse(raw) as unknown;
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
			return parsed as Record<string, unknown>;
		}
		return {};
	} catch {
		return {};
	}
}

function extractToken(req: IncomingMessage, url: URL): string | null {
	const auth = req.headers.authorization;
	if (auth && /^Bearer\s+/i.test(auth)) {
		return auth.replace(/^Bearer\s+/i, "").trim();
	}
	const headerToken = req.headers["x-recordly-token"];
	if (typeof headerToken === "string" && headerToken.trim()) {
		return headerToken.trim();
	}
	const queryToken = url.searchParams.get("token");
	return queryToken?.trim() || null;
}

function authorize(req: IncomingMessage, url: URL, config: AutomationConfig): boolean {
	if (!config.token) return true;
	const provided = extractToken(req, url);
	return Boolean(provided && provided === config.token);
}

async function listScreenSources(): Promise<SelectedSource[]> {
	const sources = await desktopCapturer.getSources({
		types: ["screen"],
		thumbnailSize: { width: 0, height: 0 },
	});
	return sources.map((source) => ({
		id: source.id,
		name: source.name,
		originalName: source.name,
		display_id: source.display_id,
		thumbnail: null,
		appIcon: null,
		sourceType: "screen" as const,
	}));
}

async function selectPrimaryScreen(): Promise<SelectedSource | null> {
	const screens = await listScreenSources();
	if (screens.length === 0) return null;
	const preferred =
		screens.find((s) => /primary|entire screen|screen 1|display 1/i.test(s.name || "")) ??
		screens[0];
	setSelectedSource(preferred);
	for (const window of BrowserWindow.getAllWindows()) {
		if (!window.isDestroyed()) {
			window.webContents.send("selected-source-changed", preferred);
		}
	}
	return preferred;
}

function isNativeCaptureActive(): boolean {
	return (
		nativeScreenRecordingActive ||
		windowsNativeCaptureActive ||
		ffmpegScreenRecordingActive
	);
}

function editorWindowOpen(): boolean {
	return BrowserWindow.getAllWindows().some((w) => {
		if (w.isDestroyed()) return false;
		const url = w.webContents.getURL();
		return url.includes("editor") || url.includes("mode=editor") || /#\/?editor/.test(url);
	});
}

export function getAutomationBaseUrl(): string | null {
	return serverBaseUrl;
}

export async function startAutomationServer(deps: AutomationDeps): Promise<string | null> {
	const config = deps.getConfig();
	if (!config.enabled) {
		return null;
	}
	if (server) {
		return serverBaseUrl;
	}

	server = createServer(async (req, res) => {
		const method = (req.method || "GET").toUpperCase();
		const url = new URL(req.url || "/", `http://${config.host}:${config.port}`);

		if (method === "OPTIONS") {
			sendJson(res, 204, {});
			return;
		}

		if (method === "GET" && (url.pathname === "/health" || url.pathname === "/")) {
			const rec = deps.getRecordingState();
			const exp = deps.getExportState();
			const media = deps.getMediaState();
			sendJson(res, 200, {
				ok: true,
				service: "recordly-automation",
				version: app.getVersion(),
				recording: rec.recording || isNativeCaptureActive(),
				exportPhase: exp.phase,
				exportState: exp,
				mediaReady: media.ready,
				quiet: Boolean(config.quiet),
				editorOpen: editorWindowOpen(),
				port: config.port,
				auth_required: Boolean(config.token),
				surfaces: [
					"recording",
					"style",
					"presets",
					"export",
					"export-polish",
					"media",
					"webcam",
					"quiet-ui",
				],
				note: config.quiet
					? "Quiet UI: windows stay hidden; still requires a real desktop/GPU session."
					: undefined,
			});
			return;
		}

		if (!authorize(req, url, config)) {
			sendJson(res, 401, { ok: false, error: "unauthorized" });
			return;
		}

		try {
			// ── Recording ─────────────────────────────────────────────
			if (method === "GET" && url.pathname === "/status") {
				const rec = deps.getRecordingState();
				const exp = deps.getExportState();
				const media = deps.getMediaState();
				sendJson(res, 200, {
					ok: true,
					recording: rec.recording || isNativeCaptureActive(),
					sourceName: rec.sourceName || selectedSource?.name || null,
					selectedSource: selectedSource
						? {
								id: selectedSource.id,
								name: selectedSource.name,
								display_id: selectedSource.display_id,
								sourceType: selectedSource.sourceType,
							}
						: null,
					currentVideoPath,
					nativeCaptureActive: isNativeCaptureActive(),
					exportState: exp,
					media,
					quiet: Boolean(config.quiet),
					editorOpen: editorWindowOpen(),
					updatedAtMs: rec.updatedAtMs,
					version: app.getVersion(),
				});
				return;
			}

			if (method === "GET" && url.pathname === "/mode") {
				sendJson(res, 200, {
					ok: true,
					quiet: Boolean(config.quiet),
					enabled: config.enabled,
					port: config.port,
					host: config.host,
					auth_required: Boolean(config.token),
					headless: false,
					note: "Not true headless: a display/GPU session is required. quiet=hide windows only.",
				});
				return;
			}

			if (method === "POST" && url.pathname === "/ui/show") {
				deps.setUiVisible?.(true);
				sendJson(res, 200, { ok: true, visible: true });
				return;
			}

			if (method === "POST" && url.pathname === "/ui/hide") {
				deps.setUiVisible?.(false);
				sendJson(res, 200, { ok: true, visible: false });
				return;
			}

			if (method === "GET" && url.pathname === "/sources") {
				const screens = await listScreenSources();
				sendJson(res, 200, {
					ok: true,
					sources: screens.map((s) => ({
						id: s.id,
						name: s.name,
						display_id: s.display_id,
						sourceType: s.sourceType,
					})),
					selectedSourceId: selectedSource?.id ?? null,
				});
				return;
			}

			if (method === "POST" && url.pathname === "/sources/select-primary") {
				const source = await selectPrimaryScreen();
				if (!source) {
					sendJson(res, 409, { ok: false, error: "no_screen_sources" });
					return;
				}
				sendJson(res, 200, {
					ok: true,
					selectedSource: {
						id: source.id,
						name: source.name,
						display_id: source.display_id,
					},
				});
				return;
			}

			if (method === "POST" && url.pathname === "/sources/select") {
				const body = await parseJsonBody(req);
				const id = typeof body.id === "string" ? body.id : null;
				const name = typeof body.name === "string" ? body.name : null;
				const screens = await listScreenSources();
				let match: SelectedSource | undefined;
				if (id) {
					match = screens.find((s) => s.id === id);
				} else if (name) {
					match = screens.find((s) => (s.name || "").toLowerCase() === name.toLowerCase());
				} else if (typeof body.index === "number") {
					match = screens[body.index];
				}
				if (!match) {
					sendJson(res, 404, {
						ok: false,
						error: "source_not_found",
						sources: screens.map((s) => s.id),
					});
					return;
				}
				setSelectedSource(match);
				for (const window of BrowserWindow.getAllWindows()) {
					if (!window.isDestroyed()) {
						window.webContents.send("selected-source-changed", match);
					}
				}
				sendJson(res, 200, {
					ok: true,
					selectedSource: {
						id: match.id,
						name: match.name,
						display_id: match.display_id,
					},
				});
				return;
			}

			if (method === "POST" && url.pathname === "/recording/start") {
				const body = await parseJsonBody(req);
				const skipCountdown = body.skipCountdown !== false;
				const ensureSource = body.ensureSource !== false;
				if (ensureSource && !selectedSource) {
					const source = await selectPrimaryScreen();
					if (!source) {
						sendJson(res, 409, { ok: false, error: "no_screen_sources" });
						return;
					}
				}
				const rec = deps.getRecordingState();
				if (rec.recording || isNativeCaptureActive()) {
					sendJson(res, 200, { ok: true, alreadyRecording: true });
					return;
				}
				await deps.ensureHud?.();
				deps.focusHud?.();
				deps.broadcastRecordingCommand({ action: "start", skipCountdown });
				sendJson(res, 200, { ok: true, started: true, skipCountdown, quiet: config.quiet });
				return;
			}

			if (method === "POST" && url.pathname === "/recording/stop") {
				const rec = deps.getRecordingState();
				if (!rec.recording && !isNativeCaptureActive()) {
					sendJson(res, 200, { ok: true, alreadyStopped: true });
					return;
				}
				deps.broadcastRecordingCommand({ action: "stop" });
				sendJson(res, 200, { ok: true, stopped: true });
				return;
			}

			if (method === "POST" && url.pathname === "/recording/toggle") {
				const body = await parseJsonBody(req);
				const skipCountdown = body.skipCountdown !== false;
				deps.focusHud?.();
				deps.broadcastRecordingCommand({ action: "toggle", skipCountdown });
				sendJson(res, 200, { ok: true, toggled: true });
				return;
			}

			// ── Style / catalog ───────────────────────────────────────
			if (method === "GET" && url.pathname === "/style/surface") {
				sendJson(res, 200, { ok: true, ...describeStyleSurface() });
				return;
			}

			if (method === "GET" && url.pathname === "/style/catalog") {
				sendJson(res, 200, { ok: true, catalog: buildStyleCatalog() });
				return;
			}

			if (method === "GET" && url.pathname === "/style") {
				const prefs = loadPersistedEditorPreferences();
				sendJson(res, 200, {
					ok: true,
					preferences: prefs,
					editorOpen: editorWindowOpen(),
					note: "preferences = last persisted defaults (also used for new takes). Live editor may differ until apply.",
				});
				return;
			}

			if (
				(method === "POST" || method === "PATCH") &&
				(url.pathname === "/style" || url.pathname === "/style/apply")
			) {
				const body = (await parseJsonBody(req)) as StylePatchInput;
				const persist = body.persist !== false;
				const apply = body.apply !== false;
				const flat = styleInputToFlatPatch(body);
				if (Object.keys(flat).length === 0) {
					sendJson(res, 400, { ok: false, error: "empty_style_patch" });
					return;
				}
				let preferences = loadPersistedEditorPreferences();
				if (persist) {
					preferences = persistEditorPreferencesPatch(flat);
				}
				if (apply) {
					await deps.ensureEditor?.();
					deps.focusEditor?.();
					deps.broadcastEditorCommand({
						action: "apply-style",
						patch: flat,
						persist,
					});
				}
				sendJson(res, 200, {
					ok: true,
					applied: apply,
					persisted: persist,
					patch: flat,
					preferences,
					editorOpen: editorWindowOpen(),
				});
				return;
			}

			// ── Webcam (partial) ──────────────────────────────────────
			if (method === "POST" && url.pathname === "/webcam") {
				const body = await parseJsonBody(req);
				const flat = styleInputToFlatPatch({ webcam: body as StylePatchInput["webcam"] });
				const persist = body.persist !== false;
				if (persist) {
					persistEditorPreferencesPatch(flat);
				}
				deps.focusEditor?.();
				deps.broadcastEditorCommand({
					action: "apply-style",
					patch: flat,
					persist,
				});
				sendJson(res, 200, {
					ok: true,
					status: "partial",
					note: "File path overlay applied. Live OBS Virtual Cam device bind is planned.",
					patch: flat,
				});
				return;
			}

			// ── Presets (native editor Presets UI) ────────────────────
			if (method === "GET" && url.pathname === "/presets") {
				const presets = loadPersistedEditorPresets();
				sendJson(res, 200, {
					ok: true,
					presets: presets.map((p) => ({
						id: p.id,
						name: p.name,
						createdAt: p.createdAt,
						updatedAt: p.updatedAt,
						hasSnapshot: Boolean(p.snapshot),
					})),
					count: presets.length,
					note: "Same list as the editor Presets dropdown.",
				});
				return;
			}

			if (method === "POST" && url.pathname === "/presets/apply") {
				const body = await parseJsonBody(req);
				const id = typeof body.id === "string" ? body.id : undefined;
				const name = typeof body.name === "string" ? body.name : undefined;
				if (!id && !name) {
					sendJson(res, 400, { ok: false, error: "id_or_name_required" });
					return;
				}
				const presets = loadPersistedEditorPresets();
				const match = findPreset(presets, { id, name });
				if (!match) {
					sendJson(res, 404, {
						ok: false,
						error: "preset_not_found",
						presets: presets.map((p) => ({ id: p.id, name: p.name })),
					});
					return;
				}
				// Prefer applying via editor so live UI updates; also seed preferences from snapshot.
				if (match.snapshot && body.persist !== false) {
					persistEditorPreferencesPatch(match.snapshot);
				}
				deps.focusEditor?.();
				deps.broadcastEditorCommand({
					action: "apply-preset",
					presetId: match.id,
					presetName: match.name,
				});
				// Fallback: if editor not open, snapshot still persisted above
				if (match.snapshot) {
					deps.broadcastEditorCommand({
						action: "apply-style",
						patch: match.snapshot,
						persist: false,
					});
				}
				sendJson(res, 200, {
					ok: true,
					preset: { id: match.id, name: match.name },
					editorOpen: editorWindowOpen(),
				});
				return;
			}

			if (method === "POST" && url.pathname === "/presets/save") {
				const body = await parseJsonBody(req);
				const name = typeof body.name === "string" ? body.name.trim() : "";
				if (!name) {
					sendJson(res, 400, { ok: false, error: "name_required" });
					return;
				}
				deps.focusEditor?.();
				deps.broadcastEditorCommand({ action: "save-preset", name });
				sendJson(res, 200, {
					ok: true,
					queued: true,
					name,
					note: "Editor captures current look into the same Presets store as the GUI.",
					editorOpen: editorWindowOpen(),
				});
				return;
			}

			if (method === "POST" && url.pathname === "/presets/delete") {
				const body = await parseJsonBody(req);
				const id = typeof body.id === "string" ? body.id : "";
				if (!id) {
					sendJson(res, 400, { ok: false, error: "id_required" });
					return;
				}
				deps.broadcastEditorCommand({ action: "delete-preset", presetId: id });
				sendJson(res, 200, { ok: true, queued: true, presetId: id });
				return;
			}

			// ── Export ────────────────────────────────────────────────
			if (method === "GET" && url.pathname === "/export") {
				const prefs = loadPersistedEditorPreferences();
				const exp = deps.getExportState();
				sendJson(res, 200, {
					ok: true,
					state: exp,
					settings: {
						exportFormat: prefs.exportFormat ?? "mp4",
						exportEncodingMode: prefs.exportEncodingMode ?? "balanced",
						exportQuality: prefs.exportQuality ?? "good",
						exportBackendPreference: prefs.exportBackendPreference ?? "auto",
						exportPipelineModel: prefs.exportPipelineModel ?? "modern",
						mp4FrameRate: prefs.mp4FrameRate,
						gifFrameRate: prefs.gifFrameRate,
						gifLoop: prefs.gifLoop,
						gifSizePreset: prefs.gifSizePreset,
					},
					editorOpen: editorWindowOpen(),
				});
				return;
			}

			if (
				(method === "POST" || method === "PATCH") &&
				url.pathname === "/export/settings"
			) {
				const body = (await parseJsonBody(req)) as ExportSettingsPatch & {
					persist?: boolean;
				};
				const flat = exportSettingsToFlatPatch(body);
				const persist = body.persist !== false;
				if (Object.keys(flat).length === 0) {
					sendJson(res, 400, { ok: false, error: "empty_export_settings" });
					return;
				}
				let preferences = loadPersistedEditorPreferences();
				if (persist) {
					preferences = persistEditorPreferencesPatch(flat);
				}
				deps.focusEditor?.();
				deps.broadcastEditorCommand({
					action: "export-settings",
					settings: body,
					persist,
				});
				sendJson(res, 200, {
					ok: true,
					settings: flat,
					preferences,
					persisted: persist,
				});
				return;
			}

			if (method === "POST" && url.pathname === "/export/start") {
				const body = (await parseJsonBody(req)) as ExportStartRequest;
				const outputPath =
					typeof body.outputPath === "string" && body.outputPath.trim()
						? body.outputPath.trim()
						: undefined;
				const applySettings = body.applySettings !== false;
				const settings: ExportSettingsPatch = { ...body };
				delete (settings as { outputPath?: string }).outputPath;
				delete (settings as { applySettings?: boolean }).applySettings;

				if (applySettings && Object.keys(exportSettingsToFlatPatch(settings)).length > 0) {
					persistEditorPreferencesPatch(exportSettingsToFlatPatch(settings));
				}

				deps.setExportState({
					phase: "running",
					message: "export_queued",
					outputPath: outputPath ?? null,
					updatedAtMs: Date.now(),
				});
				await deps.ensureEditor?.();
				deps.focusEditor?.();
				deps.broadcastEditorCommand({
					action: "export-start",
					settings: applySettings ? settings : undefined,
					outputPath,
				});
				sendJson(res, 200, {
					ok: true,
					queued: true,
					outputPath: outputPath ?? null,
					settings: applySettings ? settings : undefined,
					editorOpen: editorWindowOpen(),
					note: outputPath
						? "Will write to outputPath without save dialog when editor is open."
						: "Editor may show save dialog if no outputPath provided.",
				});
				return;
			}

			if (method === "POST" && url.pathname === "/export/cancel") {
				deps.broadcastEditorCommand({ action: "export-cancel" });
				deps.setExportState({
					phase: "canceled",
					message: "cancel_requested",
					updatedAtMs: Date.now(),
				});
				sendJson(res, 200, { ok: true, canceled: true });
				return;
			}

			// ── Media open (editor polish path) ───────────────────────
			if (method === "GET" && url.pathname === "/media") {
				sendJson(res, 200, { ok: true, media: deps.getMediaState() });
				return;
			}

			if (method === "POST" && (url.pathname === "/media/open" || url.pathname === "/open")) {
				const body = await parseJsonBody(req);
				const filePath =
					typeof body.path === "string"
						? body.path.trim()
						: typeof body.inputPath === "string"
							? body.inputPath.trim()
							: "";
				if (!filePath) {
					sendJson(res, 400, { ok: false, error: "path_required" });
					return;
				}
				const kindRaw = typeof body.kind === "string" ? body.kind : "auto";
				const kind =
					kindRaw === "video" || kindRaw === "project"
						? kindRaw
						: guessMediaKind(filePath);

				deps.setMediaState({
					ready: false,
					path: filePath,
					kind,
					error: null,
					updatedAtMs: Date.now(),
				});
				await deps.ensureEditor?.();
				deps.focusEditor?.();
				deps.broadcastEditorCommand({
					action: "open-media",
					path: filePath,
					kind,
				});

				const wait = body.wait !== false;
				if (!wait) {
					sendJson(res, 200, {
						ok: true,
						queued: true,
						path: filePath,
						kind,
					});
					return;
				}

				const timeoutMs =
					typeof body.timeoutMs === "number" && body.timeoutMs > 0
						? body.timeoutMs
						: 30_000;
				const media = await waitForMediaReady(deps, filePath, timeoutMs);
				sendJson(res, media.ready ? 200 : 504, {
					ok: media.ready,
					media,
					path: filePath,
					kind,
				});
				return;
			}

			/**
			 * Unattended polish pipeline:
			 * open input → optional preset/style → export to outputPath.
			 * Ideal after external capture (ffmpeg) or a prior /recording/stop take.
			 */
			if (
				method === "POST" &&
				(url.pathname === "/export/polish" || url.pathname === "/polish")
			) {
				const body = await parseJsonBody(req);
				const inputPath =
					typeof body.inputPath === "string"
						? body.inputPath.trim()
						: typeof body.path === "string"
							? body.path.trim()
							: "";
				const outputPath =
					typeof body.outputPath === "string" ? body.outputPath.trim() : "";
				if (!inputPath) {
					sendJson(res, 400, { ok: false, error: "inputPath_required" });
					return;
				}
				if (!outputPath) {
					sendJson(res, 400, {
						ok: false,
						error: "outputPath_required",
						note: "Polish export requires outputPath to skip the save dialog.",
					});
					return;
				}

				const kind =
					body.kind === "video" || body.kind === "project"
						? body.kind
						: guessMediaKind(inputPath);

				deps.setMediaState({
					ready: false,
					path: inputPath,
					kind,
					error: null,
					updatedAtMs: Date.now(),
				});
				deps.setExportState({
					phase: "running",
					message: "polish_open",
					outputPath,
					updatedAtMs: Date.now(),
				});

				await deps.ensureEditor?.();
				deps.focusEditor?.();
				deps.broadcastEditorCommand({
					action: "open-media",
					path: inputPath,
					kind,
				});

				const openTimeout =
					typeof body.openTimeoutMs === "number" && body.openTimeoutMs > 0
						? body.openTimeoutMs
						: 45_000;
				const media = await waitForMediaReady(deps, inputPath, openTimeout);
				if (!media.ready) {
					deps.setExportState({
						phase: "error",
						message: media.error || "media_not_ready",
						outputPath,
						updatedAtMs: Date.now(),
					});
					sendJson(res, 504, {
						ok: false,
						error: "media_not_ready",
						media,
					});
					return;
				}

				// Style / preset after media is loaded
				const presetName =
					typeof body.presetName === "string" ? body.presetName.trim() : "";
				const presetId = typeof body.presetId === "string" ? body.presetId.trim() : "";
				if (presetId || presetName) {
					deps.broadcastEditorCommand({
						action: "apply-preset",
						presetId: presetId || undefined,
						presetName: presetName || undefined,
					});
					await sleep(150);
				} else if (body.style && typeof body.style === "object") {
					const flat = styleInputToFlatPatch(body.style as StylePatchInput);
					if (Object.keys(flat).length > 0) {
						if (body.persistStyle !== false) {
							persistEditorPreferencesPatch(flat);
						}
						deps.broadcastEditorCommand({
							action: "apply-style",
							patch: flat,
							persist: body.persistStyle !== false,
						});
						await sleep(150);
					}
				}

				const exportSettings = exportSettingsToFlatPatch(
					body as ExportSettingsPatch,
				);
				if (Object.keys(exportSettings).length > 0) {
					persistEditorPreferencesPatch(exportSettings);
				}

				// Settle so the video element has dimensions/frames for the exporter.
				await sleep(typeof body.settleMs === "number" ? body.settleMs : 1500);

				deps.setExportState({
					phase: "running",
					message: "polish_export",
					outputPath,
					updatedAtMs: Date.now(),
				});
				deps.broadcastEditorCommand({
					action: "export-start",
					settings: body as ExportSettingsPatch,
					outputPath,
				});

				// Default: return immediately and let clients poll GET /export.
				// Pass wait=true only when the client sets a long HTTP timeout.
				const waitExport = body.wait === true;
				if (!waitExport) {
					sendJson(res, 200, {
						ok: true,
						queued: true,
						inputPath,
						outputPath,
						media,
						note: "Export running; poll GET /export or GET /status",
					});
					return;
				}

				const exportTimeout =
					typeof body.timeoutMs === "number" && body.timeoutMs > 0
						? body.timeoutMs
						: 10 * 60_000;
				const exportStart = Date.now();
				let final = deps.getExportState();
				while (Date.now() - exportStart < exportTimeout) {
					final = deps.getExportState();
					if (
						final.phase === "done" ||
						final.phase === "error" ||
						final.phase === "canceled"
					) {
						break;
					}
					await sleep(400);
				}
				const done = final.phase === "done";
				sendJson(res, done ? 200 : 504, {
					ok: done,
					exportState: final,
					inputPath,
					outputPath,
					media,
				});
				return;
			}

			sendJson(res, 404, { ok: false, error: "not_found", path: url.pathname });
		} catch (error) {
			console.error("[automation] request failed:", error);
			sendJson(res, 500, {
				ok: false,
				error: "internal_error",
				message: error instanceof Error ? error.message : String(error),
			});
		}
	});

	await new Promise<void>((resolve, reject) => {
		server!.once("error", reject);
		server!.listen(config.port, config.host, () => {
			serverBaseUrl = `http://${config.host}:${config.port}`;
			console.log(
				`[automation] Listening on ${serverBaseUrl}` +
					(config.token ? " (token auth enabled)" : " (no token — localhost only)"),
			);
			resolve();
		});
	});

	return serverBaseUrl;
}

export async function stopAutomationServer(): Promise<void> {
	if (!server) return;
	const s = server;
	server = null;
	serverBaseUrl = null;
	await new Promise<void>((resolve) => {
		s.close(() => resolve());
	});
}
