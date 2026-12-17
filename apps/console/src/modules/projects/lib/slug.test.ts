import { describe, expect, it } from "vitest";

import { availableProjectSlug, slugify } from "./slug";

describe("slugify", () => {
	it("turns a folder name into a slug the API accepts", () => {
		expect(slugify("My App_v2")).toBe("my-app-v2");
		expect(slugify("  Grid  ")).toBe("grid");
		expect(slugify("Café Menu!")).toBe("cafe-menu");
		expect(slugify("--weird--name--")).toBe("weird-name");
	});
});

describe("availableProjectSlug", () => {
	it("offers an available and valid short name immediately on picking a folder", () => {
		expect(availableProjectSlug("Grid", new Set(["grid", "grid-2"]))).toBe("grid-3");
		expect(availableProjectSlug("G", new Set())).toBe("g-project");
		expect(availableProjectSlug("…", new Set())).toBe("project");
		const long = "a".repeat(64);
		expect(availableProjectSlug(long, new Set([long]))).toBe(`${"a".repeat(62)}-2`);
		expect(availableProjectSlug(`${"a".repeat(63)}-hello`, new Set())).toBe("a".repeat(63));
	});
});
