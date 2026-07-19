import { describe, expect, it } from "vitest";
import { DEFAULT_AUTOMATION_PORT, resolveAutomationConfig } from "./config";

describe("resolveAutomationConfig", () => {
	it("is disabled by default", () => {
		const cfg = resolveAutomationConfig({}, ["electron", "."]);
		expect(cfg.enabled).toBe(false);
		expect(cfg.port).toBe(DEFAULT_AUTOMATION_PORT);
		expect(cfg.token).toBeNull();
	});

	it("enables via RECORDLY_AUTOMATION=1", () => {
		const cfg = resolveAutomationConfig({ RECORDLY_AUTOMATION: "1" }, ["electron", "."]);
		expect(cfg.enabled).toBe(true);
		expect(cfg.port).toBe(DEFAULT_AUTOMATION_PORT);
	});

	it("enables via RECORDLY_AUTOMATION_PORT", () => {
		const cfg = resolveAutomationConfig({ RECORDLY_AUTOMATION_PORT: "19001" }, [
			"electron",
			".",
		]);
		expect(cfg.enabled).toBe(true);
		expect(cfg.port).toBe(19001);
	});

	it("enables via --automation flag", () => {
		const cfg = resolveAutomationConfig({}, ["electron", ".", "--automation"]);
		expect(cfg.enabled).toBe(true);
	});

	it("parses --automation-port=N", () => {
		const cfg = resolveAutomationConfig({}, [
			"electron",
			".",
			"--automation-port=19111",
		]);
		expect(cfg.enabled).toBe(true);
		expect(cfg.port).toBe(19111);
	});

	it("parses --automation-port N", () => {
		const cfg = resolveAutomationConfig({}, [
			"electron",
			".",
			"--automation-port",
			"19112",
		]);
		expect(cfg.enabled).toBe(true);
		expect(cfg.port).toBe(19112);
	});

	it("reads token from env and argv", () => {
		const fromEnv = resolveAutomationConfig(
			{ RECORDLY_AUTOMATION: "1", RECORDLY_AUTOMATION_TOKEN: "secret-a" },
			["electron", "."],
		);
		expect(fromEnv.token).toBe("secret-a");

		const fromArg = resolveAutomationConfig({ RECORDLY_AUTOMATION: "1" }, [
			"electron",
			".",
			"--automation-token=secret-b",
		]);
		expect(fromArg.token).toBe("secret-b");
	});

	it("always binds localhost", () => {
		const cfg = resolveAutomationConfig({ RECORDLY_AUTOMATION: "1" }, ["electron", "."]);
		expect(cfg.host).toBe("127.0.0.1");
	});

	it("quiet is off unless automation is on", () => {
		const alone = resolveAutomationConfig({ RECORDLY_AUTOMATION_QUIET: "1" }, [
			"electron",
			".",
		]);
		expect(alone.enabled).toBe(false);
		expect(alone.quiet).toBe(false);

		const both = resolveAutomationConfig(
			{ RECORDLY_AUTOMATION: "1", RECORDLY_AUTOMATION_QUIET: "1" },
			["electron", "."],
		);
		expect(both.enabled).toBe(true);
		expect(both.quiet).toBe(true);
	});

	it("enables quiet via --automation-quiet", () => {
		const cfg = resolveAutomationConfig({}, [
			"electron",
			".",
			"--automation",
			"--automation-quiet",
		]);
		expect(cfg.quiet).toBe(true);
	});
});
