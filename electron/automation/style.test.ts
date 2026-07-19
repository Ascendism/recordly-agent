import { describe, expect, it } from "vitest";
import { styleInputToFlatPatch, BUILTIN_GRADIENTS } from "./style";

describe("styleInputToFlatPatch", () => {
	it("maps image background name to wallpaper path", () => {
		const flat = styleInputToFlatPatch({
			background: { kind: "image", value: "tahoe-light" },
		});
		expect(String(flat.wallpaper)).toContain("tahoe-light");
	});

	it("maps solid color backgrounds", () => {
		const flat = styleInputToFlatPatch({
			background: { kind: "color", value: "0b1220" },
		});
		expect(flat.wallpaper).toBe("#0b1220");
	});

	it("maps gradient index", () => {
		const flat = styleInputToFlatPatch({
			background: { kind: "gradient", gradientIndex: 1 },
		});
		expect(flat.wallpaper).toBe(BUILTIN_GRADIENTS[1]);
	});

	it("maps nested cursor fields", () => {
		const flat = styleInputToFlatPatch({
			cursor: {
				show: true,
				style: "tahoe",
				size: 4,
				clickEffect: "ripple",
				clickEffectColor: "#FF0000",
			},
		});
		expect(flat.showCursor).toBe(true);
		expect(flat.cursorStyle).toBe("tahoe");
		expect(flat.cursorSize).toBe(4);
		expect(flat.cursorClickEffect).toBe("ripple");
		expect(flat.cursorClickEffectColor).toBe("#FF0000");
	});

	it("maps uniform padding number", () => {
		const flat = styleInputToFlatPatch({ padding: 48 });
		expect(flat.padding).toEqual({ top: 48, right: 48, bottom: 48, left: 48 });
	});

	it("maps webcam file overlay and auto-enables", () => {
		const flat = styleInputToFlatPatch({
			webcam: {
				sourcePath: "C:\\tmp\\obs.mp4",
				positionPreset: "bottom-right",
				size: 40,
			},
		});
		expect(flat.webcam).toMatchObject({
			enabled: true,
			sourcePath: "C:\\tmp\\obs.mp4",
			positionPreset: "bottom-right",
			size: 40,
		});
	});
});
