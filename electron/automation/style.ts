/**
 * Agnostic editor style surface for automation.
 *
 * Maps friendly JSON (what agents want to set) onto Recordly's flat
 * ProjectEditorState / editor preferences fields (wallpaper, cursor*, padding, webcam…).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync } from "node:fs";

export const EDITOR_PREFERENCES_KEY = "recordly.editor.preferences";
export const EDITOR_PRESETS_KEY = "recordly.editor.presets";

/**
 * Resolve app-settings.json without importing ipc/constants at module load
 * (avoids Electron app.getPath during unit tests). Uses electron.app when available.
 */
function getAppSettingsFilePath(): string {
	try {
		// Dynamic import of electron keeps vitest pure-node happy when unused paths run.
		// In the packaged main bundle `electron` is externalized and this resolves at runtime.
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		const { app } = require("electron") as typeof import("electron");
		if (app?.getPath) {
			return path.join(app.getPath("userData"), "app-settings.json");
		}
	} catch {
		/* unit tests / non-electron */
	}
	const fallbackRoot =
		process.env.APPDATA ||
		process.env.HOME ||
		process.env.USERPROFILE ||
		process.cwd();
	return path.join(fallbackRoot, "Recordly-dev", "app-settings.json");
}

function parseJsonWithByteOrderMark<T>(content: string): T | null {
	try {
		const cleaned = content.replace(/^\uFEFF/, "");
		return JSON.parse(cleaned) as T;
	} catch {
		return null;
	}
}

/** Built-in gradients (mirror SettingsPanel.tsx GRADIENTS). */
export const BUILTIN_GRADIENTS = [
	"linear-gradient( 111.6deg,  rgba(114,167,232,1) 9.4%, rgba(253,129,82,1) 43.9%, rgba(253,129,82,1) 54.8%, rgba(249,202,86,1) 86.3% )",
	"linear-gradient(120deg, #d4fc79 0%, #96e6a1 100%)",
	"radial-gradient( circle farthest-corner at 3.2% 49.6%,  rgba(80,12,139,0.87) 0%, rgba(161,10,144,0.72) 83.6% )",
	"linear-gradient( 111.6deg,  rgba(0,56,68,1) 0%, rgba(163,217,185,1) 51.5%, rgba(231, 148, 6, 1) 88.6% )",
	"linear-gradient( 107.7deg,  rgba(235,230,44,0.55) 8.4%, rgba(252,152,15,1) 90.3% )",
	"linear-gradient( 91deg,  rgba(72,154,78,1) 5.2%, rgba(251,206,70,1) 95.9% )",
	"radial-gradient( circle farthest-corner at 10% 20%,  rgba(2,37,78,1) 0%, rgba(4,56,126,1) 19.7%, rgba(85,245,221,1) 100.2% )",
	"linear-gradient( 109.6deg,  rgba(15,2,2,1) 11.2%, rgba(36,163,190,1) 91.1% )",
	"linear-gradient(135deg, #FBC8B4, #2447B1)",
	"linear-gradient(109.6deg, #F635A6, #36D860)",
	"linear-gradient(90deg, #FF0101, #4DFF01)",
	"linear-gradient(315deg, #EC0101, #5044A9)",
	"linear-gradient(45deg, #ff9a9e 0%, #fad0c4 99%, #fad0c4 100%)",
	"linear-gradient(to top, #a18cd1 0%, #fbc2eb 100%)",
	"linear-gradient(to right, #ff8177 0%, #ff867a 0%, #ff8c7f 21%, #f99185 52%, #cf556c 78%, #b12a5b 100%)",
	"linear-gradient(120deg, #84fab0 0%, #8fd3f4 100%)",
	"linear-gradient(to right, #4facfe 0%, #00f2fe 100%)",
	"linear-gradient(to top, #fcc5e4 0%, #fda34b 15%, #ff7882 35%, #c8699e 52%, #7046aa 71%, #0c1db8 87%, #020f75 100%)",
];

export const BUILTIN_CURSOR_STYLES = ["macos", "tahoe", "tahoe-inverted", "dot", "figma"] as const;

export const BUILTIN_CLICK_EFFECTS = ["none", "spotlight", "ripple", "echo"] as const;

export type BackgroundKind = "image" | "video" | "color" | "gradient" | "path";

/**
 * Friendly agent-facing style patch. All fields optional.
 * Nested groups are convenience; flat ProjectEditor field names also accepted.
 */
export type StylePatchInput = {
	/** Persist into default editor preferences (next open / new take). Default true. */
	persist?: boolean;
	/** Push into open editor window if present. Default true. */
	apply?: boolean;
	background?: {
		kind?: BackgroundKind;
		/** Wallpaper value: /wallpapers/…, #hex, gradient CSS, or absolute media path */
		value?: string;
		/** Index into built-in gradient list (0-based) when kind=gradient */
		gradientIndex?: number;
		/** Blur strength 0–8 */
		blur?: number;
	};
	wallpaper?: string;
	shadowIntensity?: number;
	backgroundBlur?: number;
	borderRadius?: number;
	padding?: number | { top?: number; right?: number; bottom?: number; left?: number };
	frame?: string | null;
	aspectRatio?: string;
	cursor?: {
		show?: boolean;
		loop?: boolean;
		style?: string;
		size?: number;
		smoothing?: number;
		motionBlur?: number;
		sway?: number;
		clickBounce?: number;
		clickBounceDuration?: number;
		clickEffect?: string;
		clickEffectColor?: string;
		clickEffectScale?: number;
		clickEffectOpacity?: number;
		clickEffectDurationMs?: number;
	};
	showCursor?: boolean;
	loopCursor?: boolean;
	cursorStyle?: string;
	cursorSize?: number;
	cursorSmoothing?: number;
	cursorMotionBlur?: number;
	cursorSway?: number;
	cursorClickBounce?: number;
	cursorClickBounceDuration?: number;
	cursorClickEffect?: string;
	cursorClickEffectColor?: string;
	cursorClickEffectScale?: number;
	cursorClickEffectOpacity?: number;
	cursorClickEffectDurationMs?: number;
	/** Webcam overlay (file path sync today; live OBS device later). */
	webcam?: {
		enabled?: boolean;
		/** Absolute path to matching talking-head video (OBS recording, etc.) */
		sourcePath?: string | null;
		timeOffsetMs?: number;
		mirror?: boolean;
		positionPreset?: string;
		positionX?: number;
		positionY?: number;
		size?: number;
		cornerRadius?: number;
		shadow?: number;
		margin?: number;
		reactToZoom?: boolean;
	};
	/** Auto-zoom behavior prefs */
	connectZooms?: boolean;
	autoApplyFreshRecordingAutoZooms?: boolean;
	/** Export defaults (also applied live when editor is open) */
	export?: ExportSettingsPatch;
	exportFormat?: string;
	exportEncodingMode?: string;
	exportQuality?: string;
	exportBackendPreference?: string;
	exportPipelineModel?: string;
	mp4FrameRate?: number;
	gifFrameRate?: number;
	gifLoop?: boolean;
	gifSizePreset?: string;
	/** Pass-through for any other known ProjectEditor flat keys */
	[key: string]: unknown;
};

export type ExportSettingsPatch = {
	format?: "mp4" | "gif" | string;
	encodingMode?: "fast" | "balanced" | "quality" | string;
	quality?: "medium" | "good" | "high" | "source" | string;
	backendPreference?: "auto" | "webcodecs" | "breeze" | string;
	pipelineModel?: "legacy" | "modern" | string;
	mp4FrameRate?: number;
	gifFrameRate?: number;
	gifLoop?: boolean;
	gifSizePreset?: string;
	includeCaptionSidecar?: boolean;
};

export type ExportStartRequest = ExportSettingsPatch & {
	/** Absolute path; skips save dialog when provided */
	outputPath?: string;
	/** Apply settings before starting (default true) */
	applySettings?: boolean;
};

export type AutomationEditorCommand =
	| {
			action: "apply-style";
			patch: FlatStylePatch;
			persist?: boolean;
	  }
	| {
			action: "apply-preset";
			presetId?: string;
			presetName?: string;
	  }
	| {
			action: "save-preset";
			name: string;
	  }
	| {
			action: "delete-preset";
			presetId: string;
	  }
	| {
			action: "export-settings";
			settings: ExportSettingsPatch;
			persist?: boolean;
	  }
	| {
			action: "export-start";
			settings?: ExportSettingsPatch;
			outputPath?: string;
	  }
	| {
			action: "export-cancel";
	  }
	| {
			/** Load a video or .recordly project into the editor (for polish/export). */
			action: "open-media";
			path: string;
			kind?: "auto" | "video" | "project";
	  }
	| {
			action: "show-ui";
	  }
	| {
			action: "hide-ui";
	  };

/** Flat patch applied to editor preferences / applyEditorPresetSnapshot merge. */
export type FlatStylePatch = Record<string, unknown>;

export type StyleCatalog = {
	backgroundKinds: BackgroundKind[];
	wallpapers: Array<{ id: string; publicPath: string; kind: "image" | "video" }>;
	gradients: Array<{ index: number; value: string }>;
	cursorStyles: string[];
	clickEffects: string[];
	webcam: {
		status: "partial";
		note: string;
		supported: string[];
		planned: string[];
	};
	extensions: {
		note: string;
		permissions: string[];
		valueForUs: string[];
	};
};

function isFiniteNumber(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value);
}

function clamp(n: number, min: number, max: number) {
	return Math.min(max, Math.max(min, n));
}

function readAppSettingsStore(): Record<string, unknown> {
	try {
		const content = readFileSync(getAppSettingsFilePath(), "utf-8");
		const parsed = parseJsonWithByteOrderMark<unknown>(content);
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
			return {};
		}
		return parsed as Record<string, unknown>;
	} catch {
		return {};
	}
}

function writeAppSettingsStore(store: Record<string, unknown>) {
	writeFileSync(getAppSettingsFilePath(), JSON.stringify(store, null, 2), "utf-8");
}

export function loadPersistedEditorPreferences(): Record<string, unknown> {
	const store = readAppSettingsStore();
	const raw = store[EDITOR_PREFERENCES_KEY];
	if (raw && typeof raw === "object" && !Array.isArray(raw)) {
		return { ...(raw as Record<string, unknown>) };
	}
	return {};
}

export function persistEditorPreferencesPatch(flat: FlatStylePatch): Record<string, unknown> {
	const store = readAppSettingsStore();
	const current = loadPersistedEditorPreferences();
	// Do not persist internal automation markers
	const { _webcamPartial, ...clean } = flat as FlatStylePatch & { _webcamPartial?: boolean };
	const next = { ...current, ...clean };
	// Deep-merge webcam if partial
	if (clean.webcam && typeof clean.webcam === "object" && current.webcam && typeof current.webcam === "object") {
		next.webcam = { ...(current.webcam as object), ...(clean.webcam as object) };
	}
	store[EDITOR_PREFERENCES_KEY] = next;
	writeAppSettingsStore(store);
	return next;
}

export type StoredEditorPreset = {
	id: string;
	name: string;
	createdAt?: string;
	updatedAt?: string;
	snapshot?: Record<string, unknown>;
};

export function loadPersistedEditorPresets(): StoredEditorPreset[] {
	const store = readAppSettingsStore();
	const raw = store[EDITOR_PRESETS_KEY];
	if (!Array.isArray(raw)) return [];
	return raw
		.filter((item): item is StoredEditorPreset => {
			return Boolean(
				item &&
					typeof item === "object" &&
					typeof (item as StoredEditorPreset).id === "string" &&
					typeof (item as StoredEditorPreset).name === "string",
			);
		})
		.map((item) => ({
			id: item.id,
			name: item.name,
			createdAt: item.createdAt,
			updatedAt: item.updatedAt,
			snapshot: item.snapshot && typeof item.snapshot === "object" ? item.snapshot : undefined,
		}));
}

export function findPreset(
	presets: StoredEditorPreset[],
	query: { id?: string; name?: string },
): StoredEditorPreset | null {
	if (query.id) {
		const byId = presets.find((p) => p.id === query.id);
		if (byId) return byId;
	}
	if (query.name) {
		const needle = query.name.trim().toLowerCase();
		return presets.find((p) => p.name.trim().toLowerCase() === needle) ?? null;
	}
	return null;
}

export function exportSettingsToFlatPatch(settings: ExportSettingsPatch): FlatStylePatch {
	const flat: FlatStylePatch = {};
	if (settings.format) flat.exportFormat = settings.format;
	if (settings.encodingMode) flat.exportEncodingMode = settings.encodingMode;
	if (settings.quality) flat.exportQuality = settings.quality;
	if (settings.backendPreference) flat.exportBackendPreference = settings.backendPreference;
	if (settings.pipelineModel) flat.exportPipelineModel = settings.pipelineModel;
	if (isFiniteNumber(settings.mp4FrameRate)) flat.mp4FrameRate = settings.mp4FrameRate;
	if (isFiniteNumber(settings.gifFrameRate)) flat.gifFrameRate = settings.gifFrameRate;
	if (typeof settings.gifLoop === "boolean") flat.gifLoop = settings.gifLoop;
	if (typeof settings.gifSizePreset === "string") flat.gifSizePreset = settings.gifSizePreset;
	return flat;
}

function resolvePublicWallpapersDir(): string | null {
	// electron/automation → electron → app root
	const here = path.dirname(fileURLToPath(import.meta.url));
	const candidates = [
		path.join(here, "..", "..", "public", "wallpapers"),
		path.join(process.env.APP_ROOT || "", "public", "wallpapers"),
		path.join(process.env.APP_ROOT || "", "dist", "wallpapers"),
	];
	for (const c of candidates) {
		if (c && fs.existsSync(c)) return c;
	}
	return null;
}

export function listBundledWallpapers(): StyleCatalog["wallpapers"] {
	const dir = resolvePublicWallpapersDir();
	if (!dir) {
		return [
			{ id: "tahoe-light", publicPath: "/wallpapers/tahoe-light.jpg", kind: "image" },
			{ id: "wispysky", publicPath: "/wallpapers/wispysky.mp4", kind: "video" },
		];
	}
	const files = fs.readdirSync(dir);
	return files
		.filter((f) => /\.(jpe?g|png|webp|gif|mp4|webm)$/i.test(f))
		.sort()
		.map((fileName) => {
			const kind = /\.(mp4|webm)$/i.test(fileName) ? ("video" as const) : ("image" as const);
			const id = fileName.replace(/\.[^.]+$/, "");
			return {
				id,
				publicPath: `/wallpapers/${fileName}`,
				kind,
			};
		});
}

export function buildStyleCatalog(): StyleCatalog {
	return {
		backgroundKinds: ["image", "video", "color", "gradient", "path"],
		wallpapers: listBundledWallpapers(),
		gradients: BUILTIN_GRADIENTS.map((value, index) => ({ index, value })),
		cursorStyles: [...BUILTIN_CURSOR_STYLES],
		clickEffects: [...BUILTIN_CLICK_EFFECTS],
		webcam: {
			status: "partial",
			note: "File-based talking-head overlay works via style.webcam.sourcePath. Live OBS Virtual Cam device bind is planned (not yet automated).",
			supported: [
				"enabled",
				"sourcePath (mp4/webm of host talking-head)",
				"timeOffsetMs",
				"positionPreset / size / cornerRadius / mirror / reactToZoom",
			],
			planned: [
				"select live webcam/OBS virtual camera device id at record time",
				"auto-attach simultaneous webcam recording from HUD",
				"POST /webcam/attach-file after external OBS export",
			],
		},
		extensions: {
			note: "Local extensions (userData/extensions) can register wallpapers, frames, cursor styles, render hooks. Marketplace is optional; SSL errors only affect Browse.",
			permissions: ["render", "cursor", "audio", "timeline", "ui", "assets", "export"],
			valueForUs: [
				"Custom brand wallpapers / device frames without forking core UI",
				"Cursor click effects matching product brand",
				"Render hooks for watermarks / end cards on export",
				"Settings panels for product-specific polish knobs",
			],
		},
	};
}

function resolveBackgroundWallpaper(input: StylePatchInput): string | undefined {
	if (typeof input.wallpaper === "string" && input.wallpaper.trim()) {
		return input.wallpaper.trim();
	}
	const bg = input.background;
	if (!bg || typeof bg !== "object") return undefined;

	if (typeof bg.gradientIndex === "number" && Number.isFinite(bg.gradientIndex)) {
		const g = BUILTIN_GRADIENTS[Math.floor(bg.gradientIndex)];
		if (g) return g;
	}

	if (typeof bg.value === "string" && bg.value.trim()) {
		const value = bg.value.trim();
		const kind = bg.kind;
		if (kind === "color" && !value.startsWith("#")) {
			return `#${value.replace(/^#/, "")}`;
		}
		if (kind === "image" && !value.startsWith("/") && !value.includes(":") && !value.startsWith("linear") && !value.startsWith("radial") && !value.startsWith("#")) {
			// bare name → bundled wallpaper
			const wallpapers = listBundledWallpapers();
			const match =
				wallpapers.find((w) => w.id === value || w.publicPath.endsWith(`/${value}`)) ||
				wallpapers.find((w) => w.publicPath.includes(value));
			if (match) return match.publicPath;
			return value.startsWith("wallpapers/") ? `/${value}` : `/wallpapers/${value}`;
		}
		return value;
	}
	return undefined;
}

/**
 * Convert friendly + flat input into a flat editor preferences / snapshot patch.
 */
export function styleInputToFlatPatch(input: StylePatchInput): FlatStylePatch {
	const flat: FlatStylePatch = {};

	const wallpaper = resolveBackgroundWallpaper(input);
	if (wallpaper) flat.wallpaper = wallpaper;

	if (input.background && isFiniteNumber(input.background.blur)) {
		flat.backgroundBlur = clamp(input.background.blur, 0, 8);
	}
	if (isFiniteNumber(input.backgroundBlur)) {
		flat.backgroundBlur = clamp(input.backgroundBlur, 0, 8);
	}
	if (isFiniteNumber(input.shadowIntensity)) {
		flat.shadowIntensity = clamp(input.shadowIntensity, 0, 2);
	}
	if (isFiniteNumber(input.borderRadius)) {
		flat.borderRadius = clamp(input.borderRadius, 0, 120);
	}

	if (typeof input.padding === "number" && Number.isFinite(input.padding)) {
		const p = clamp(input.padding, 0, 200);
		flat.padding = { top: p, right: p, bottom: p, left: p };
	} else if (input.padding && typeof input.padding === "object") {
		const p = input.padding as Record<string, unknown>;
		flat.padding = {
			top: isFiniteNumber(p.top) ? clamp(p.top, 0, 200) : 40,
			right: isFiniteNumber(p.right) ? clamp(p.right, 0, 200) : 40,
			bottom: isFiniteNumber(p.bottom) ? clamp(p.bottom, 0, 200) : 40,
			left: isFiniteNumber(p.left) ? clamp(p.left, 0, 200) : 40,
		};
	}

	if (input.frame === null || typeof input.frame === "string") {
		flat.frame = input.frame;
	}
	if (typeof input.aspectRatio === "string") {
		flat.aspectRatio = input.aspectRatio;
	}

	const cursor = input.cursor && typeof input.cursor === "object" ? input.cursor : null;
	if (cursor) {
		if (typeof cursor.show === "boolean") flat.showCursor = cursor.show;
		if (typeof cursor.loop === "boolean") flat.loopCursor = cursor.loop;
		if (typeof cursor.style === "string") flat.cursorStyle = cursor.style;
		if (isFiniteNumber(cursor.size)) flat.cursorSize = clamp(cursor.size, 0.5, 12);
		if (isFiniteNumber(cursor.smoothing)) flat.cursorSmoothing = clamp(cursor.smoothing, 0, 1);
		if (isFiniteNumber(cursor.motionBlur)) flat.cursorMotionBlur = clamp(cursor.motionBlur, 0, 2);
		if (isFiniteNumber(cursor.sway)) flat.cursorSway = clamp(cursor.sway, 0, 2);
		if (isFiniteNumber(cursor.clickBounce)) flat.cursorClickBounce = clamp(cursor.clickBounce, 0, 5);
		if (isFiniteNumber(cursor.clickBounceDuration)) {
			flat.cursorClickBounceDuration = clamp(cursor.clickBounceDuration, 50, 2000);
		}
		if (typeof cursor.clickEffect === "string") flat.cursorClickEffect = cursor.clickEffect;
		if (typeof cursor.clickEffectColor === "string") {
			flat.cursorClickEffectColor = cursor.clickEffectColor;
		}
		if (isFiniteNumber(cursor.clickEffectScale)) {
			flat.cursorClickEffectScale = clamp(cursor.clickEffectScale, 0.1, 4);
		}
		if (isFiniteNumber(cursor.clickEffectOpacity)) {
			flat.cursorClickEffectOpacity = clamp(cursor.clickEffectOpacity, 0, 1);
		}
		if (isFiniteNumber(cursor.clickEffectDurationMs)) {
			flat.cursorClickEffectDurationMs = clamp(cursor.clickEffectDurationMs, 50, 3000);
		}
	}

	// Flat aliases
	const flatKeys = [
		"showCursor",
		"loopCursor",
		"cursorStyle",
		"cursorSize",
		"cursorSmoothing",
		"cursorMotionBlur",
		"cursorSway",
		"cursorClickBounce",
		"cursorClickBounceDuration",
		"cursorClickEffect",
		"cursorClickEffectColor",
		"cursorClickEffectScale",
		"cursorClickEffectOpacity",
		"cursorClickEffectDurationMs",
		"connectZooms",
		"autoApplyFreshRecordingAutoZooms",
		"zoomInDurationMs",
		"zoomOutDurationMs",
		"exportFormat",
		"exportEncodingMode",
		"exportQuality",
		"exportBackendPreference",
		"exportPipelineModel",
		"mp4FrameRate",
		"gifFrameRate",
		"gifLoop",
		"gifSizePreset",
	] as const;
	for (const key of flatKeys) {
		if (input[key] !== undefined) {
			flat[key] = input[key];
		}
	}

	if (input.export && typeof input.export === "object") {
		Object.assign(flat, exportSettingsToFlatPatch(input.export as ExportSettingsPatch));
	}

	if (input.webcam && typeof input.webcam === "object") {
		const w = input.webcam;
		const webcam: Record<string, unknown> = {};
		if (typeof w.enabled === "boolean") webcam.enabled = w.enabled;
		if (w.sourcePath === null || typeof w.sourcePath === "string") {
			webcam.sourcePath = w.sourcePath;
			// Enabling when a path is provided is usually what agents want
			if (typeof w.sourcePath === "string" && w.sourcePath.trim() && w.enabled === undefined) {
				webcam.enabled = true;
			}
		}
		if (isFiniteNumber(w.timeOffsetMs)) webcam.timeOffsetMs = w.timeOffsetMs;
		if (typeof w.mirror === "boolean") webcam.mirror = w.mirror;
		if (typeof w.positionPreset === "string") webcam.positionPreset = w.positionPreset;
		if (isFiniteNumber(w.positionX)) webcam.positionX = clamp(w.positionX, 0, 1);
		if (isFiniteNumber(w.positionY)) webcam.positionY = clamp(w.positionY, 0, 1);
		if (isFiniteNumber(w.size)) webcam.size = clamp(w.size, 5, 80);
		if (isFiniteNumber(w.cornerRadius)) webcam.cornerRadius = clamp(w.cornerRadius, 0, 100);
		if (isFiniteNumber(w.shadow)) webcam.shadow = clamp(w.shadow, 0, 1);
		if (isFiniteNumber(w.margin)) webcam.margin = clamp(w.margin, 0, 120);
		if (typeof w.reactToZoom === "boolean") webcam.reactToZoom = w.reactToZoom;
		if (Object.keys(webcam).length > 0) {
			// Partial webcam merge happens in renderer; pass partial object
			flat.webcam = webcam;
			flat._webcamPartial = true;
		}
	}

	return flat;
}

export function describeStyleSurface() {
	return {
		service: "recordly-automation-style",
		phases: {
			recording: ["POST /recording/start|stop", "GET /sources"],
			editor: [
				"GET /style",
				"POST /style  (background, cursor, frame, padding, shadow, export…)",
				"GET /style/catalog",
				"GET /presets  (native editor Presets dropdown)",
				"POST /presets/apply  { id | name }",
				"POST /presets/save   { name }  — capture current editor look",
				"POST /webcam  (file overlay; live OBS later)",
				"GET|POST /export/settings",
				"POST /export/start  { format, quality, outputPath? }",
				"POST /export/cancel",
			],
		},
		background: {
			kinds: ["image", "video", "color", "gradient", "path"],
			examples: {
				image: { background: { kind: "image", value: "tahoe-light" } },
				color: { background: { kind: "color", value: "#0b1220" } },
				gradient: { background: { kind: "gradient", gradientIndex: 3 } },
				video: { background: { kind: "video", value: "/wallpapers/wispysky.mp4" } },
				customPath: {
					background: { kind: "path", value: "C:\\\\Users\\\\me\\\\brand-bg.png" },
				},
			},
		},
		presets: {
			note: "Uses the same storage as the in-app Presets UI (recordly.editor.presets). Save a look once in the GUI, then apply by name from agents.",
			exampleApply: { name: "promo-dark" },
			exampleSave: { name: "promo-dark" },
		},
		export: {
			settings: {
				format: "mp4 | gif",
				encodingMode: "fast | balanced | quality",
				quality: "medium | good | high | source",
				backendPreference: "auto | webcodecs | breeze",
				pipelineModel: "legacy | modern",
				mp4FrameRate: "number",
				gifFrameRate: "number",
				gifLoop: "boolean",
				gifSizePreset: "string",
			},
			exampleStart: {
				format: "mp4",
				quality: "high",
				encodingMode: "balanced",
				outputPath: "C:\\\\out\\\\demo.mp4",
			},
		},
		cursor: {
			fields: [
				"show",
				"style (macos|tahoe|tahoe-inverted|dot|figma|extension-id)",
				"size",
				"smoothing",
				"sway",
				"clickEffect",
				"clickEffectColor",
			],
		},
		webcam: {
			status: "stub_file_path",
			example: {
				webcam: {
					enabled: true,
					sourcePath: "C:\\\\recordings\\\\obs-talking-head.mp4",
					positionPreset: "bottom-right",
					size: 36,
					timeOffsetMs: 0,
				},
			},
		},
	};
}
