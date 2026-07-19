/**
 * Quiet / unattended UI helpers.
 *
 * Not true headless (still needs a display + GPU for capture/export).
 * When quiet: keep windows loaded but not shown so agents can drive the API
 * without HUD/editor chrome stealing focus.
 */

import { resolveAutomationConfig, type AutomationConfig } from "./config";

let cached: AutomationConfig | null = null;

export function getAutomationRuntimeConfig(): AutomationConfig {
	if (!cached) {
		cached = resolveAutomationConfig();
	}
	return cached;
}

/** True when automation is on and quiet mode requested. */
export function isAutomationQuiet(config: AutomationConfig = getAutomationRuntimeConfig()): boolean {
	return Boolean(config.enabled && config.quiet);
}

/**
 * Whether a BrowserWindow should become visible.
 * In quiet mode, windows stay created/alive but hidden unless forceShow.
 */
export function shouldShowAutomationWindow(opts?: {
	forceShow?: boolean;
	config?: AutomationConfig;
}): boolean {
	if (opts?.forceShow) return true;
	return !isAutomationQuiet(opts?.config);
}
