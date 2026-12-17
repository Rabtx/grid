import { createSignal, onSettled } from "solid-js";

import { accountStorage } from "@/lib/account-storage";
import { localStore } from "@/lib/local-store";

const KEY = "grid.mobile.pins";

function read(): string[] {
	try {
		const value: unknown = JSON.parse(accountStorage.get(KEY) ?? "[]");
		return Array.isArray(value)
			? [...new Set(value.filter((item): item is string => typeof item === "string"))]
			: [];
	} catch {
		// Malformed storage must not hide any destination.
		return [];
	}
}

/** A single view of the current person's pins, shared by the launcher and navigation drawer. */
export function createPhonePins() {
	const [items, setItems] = createSignal(read());
	onSettled(() => {
		const refresh = () => setItems(read());
		const changed = (event: StorageEvent) => {
			if (event.key === null || event.key === localStore.storageKey(KEY)) refresh();
		};
		const unsubscribe = localStore.onUserChange(refresh);
		window.addEventListener("storage", changed);
		refresh();
		return () => {
			unsubscribe();
			window.removeEventListener("storage", changed);
		};
	});
	return {
		items,
		toggle: (key: string) => {
			const next = items().includes(key)
				? items().filter((item) => item !== key)
				: [...items(), key];
			setItems(next);
			accountStorage.set(KEY, JSON.stringify(next));
		},
	};
}
