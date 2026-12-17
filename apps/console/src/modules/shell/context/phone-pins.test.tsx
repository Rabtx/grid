import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, expect, it } from "vitest";

import { accountStorage } from "@/lib/account-storage";
import { localStore } from "@/lib/local-store";
import { createPhonePins } from "./phone-pins";

let cleanup = () => {};
afterEach(() => {
	cleanup();
	localStore.setUser(null);
	localStorage.clear();
});

it("shares a pin between controls and switches lists with the signed-in account", async () => {
	localStore.setUser("person-a");
	accountStorage.set("grid.mobile.pins", "not json");
	let pins!: ReturnType<typeof createPhonePins>;
	const root = document.createElement("div");
	cleanup = render(() => {
		pins = createPhonePins();
		return <output>{pins.items().join(",")}</output>;
	}, root);
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(pins.items()).toEqual([]);
	pins.toggle("/notes");
	expect(accountStorage.get("grid.mobile.pins")).toBe('["/notes"]');
	localStore.setUser("person-b");
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(pins.items()).toEqual([]);
	pins.toggle("/board");
	localStore.setUser("person-a");
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(pins.items()).toEqual(["/notes"]);
	pins.toggle("/notes");
	flush();
	expect(pins.items()).toEqual([]);
});
