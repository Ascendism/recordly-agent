/**
 * Opt-in automation control plane config.
 *
 * Disabled by default. Enable with any of:
 *   RECORDLY_AUTOMATION=1
 *   RECORDLY_AUTOMATION_PORT=17834
 *   --automation
 *   --automation-port=17834
 *
 * Optional auth (recommended for multi-user machines):
 *   RECORDLY_AUTOMATION_TOKEN=<secret>
 *   --automation-token=<secret>
 */

export const DEFAULT_AUTOMATION_PORT = 17834;
export const AUTOMATION_HOST = "127.0.0.1";

export type AutomationConfig = {
	enabled: boolean;
	host: string;
	port: number;
	token: string | null;
};

function readArgValue(argv: string[], names: string[]): string | null {
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		for (const name of names) {
			if (arg === name && argv[i + 1]) {
				return argv[i + 1];
			}
			if (arg.startsWith(`${name}=`)) {
				return arg.slice(name.length + 1);
			}
		}
	}
	return null;
}

function hasFlag(argv: string[], names: string[]): boolean {
	return argv.some((arg) => names.includes(arg));
}

export function resolveAutomationConfig(
	env: NodeJS.ProcessEnv = process.env,
	argv: string[] = process.argv,
): AutomationConfig {
	const portFromEnv = env.RECORDLY_AUTOMATION_PORT
		? Number.parseInt(env.RECORDLY_AUTOMATION_PORT, 10)
		: Number.NaN;
	const portFromArg = readArgValue(argv, ["--automation-port"]);
	const portFromArgNum = portFromArg ? Number.parseInt(portFromArg, 10) : Number.NaN;

	const tokenFromArg = readArgValue(argv, ["--automation-token"]);
	const token = (tokenFromArg || env.RECORDLY_AUTOMATION_TOKEN || "").trim() || null;

	const envEnabled =
		env.RECORDLY_AUTOMATION === "1" ||
		env.RECORDLY_AUTOMATION === "true" ||
		Boolean(env.RECORDLY_AUTOMATION_PORT);
	const argEnabled =
		hasFlag(argv, ["--automation"]) || Number.isFinite(portFromArgNum);

	const enabled = envEnabled || argEnabled;

	let port = DEFAULT_AUTOMATION_PORT;
	if (Number.isFinite(portFromArgNum) && portFromArgNum > 0 && portFromArgNum < 65536) {
		port = portFromArgNum;
	} else if (Number.isFinite(portFromEnv) && portFromEnv > 0 && portFromEnv < 65536) {
		port = portFromEnv;
	}

	return {
		enabled,
		host: AUTOMATION_HOST,
		port,
		token,
	};
}
