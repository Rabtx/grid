import { createSignal } from "solid-js";

const BOARD_PATH = /^(\/[^/?#]+\/board\/[^/?#]+)(?:\/tasks\/[1-9]\d*)?\/?$/;
const KEYS = new Set(["view", "owner", "lane", "q", "state", "group", "sort", "empty", "hide"]);
const STORAGE_KEY = "grid:desktop-board-lenses:1";
const [version, setVersion] = createSignal(0);
const lenses = new Map<string, string>();
let loaded = false;

function desktop(): boolean {
	return (
		typeof window !== "undefined" && Boolean(window.matchMedia?.("(min-width: 64rem)")?.matches)
	);
}

function cleanSearch(search: string): string {
	const query = new URLSearchParams();
	for (const [key, value] of new URLSearchParams(search)) {
		if (KEYS.has(key) && value && !query.has(key)) query.set(key, value);
	}
	return query.toString();
}

function load(): void {
	if (loaded) return;
	loaded = true;
	try {
		const saved: unknown = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? "[]");
		if (!Array.isArray(saved)) return;
		for (const entry of saved.slice(-24)) {
			if (Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "string") {
				const query = cleanSearch(entry[1]);
				if (query) lenses.set(entry[0], query);
			}
		}
	} catch {
		// Restoring in the active tab still works when session storage is unavailable.
	}
}

/** Remember the desktop queue as visited; do not navigate or rewrite history. */
export function rememberDesktopBoard(path: string, search: string, account?: string): void {
	const board = BOARD_PATH.exec(path)?.[1];
	if (!board || !account || !desktop()) return;
	const query = cleanSearch(search);
	// A direct link to an unfiltered task doesn't clear the working queue.
	if (!query && path.replace(/\/$/, "") !== board) return;
	load();
	const key = JSON.stringify([account, board]);
	if ((lenses.get(key) ?? "") === query) return;
	lenses.delete(key);
	if (query) lenses.set(key, query);
	if (lenses.size > 24) {
		const oldest = lenses.keys().next().value;
		if (oldest) lenses.delete(oldest);
	}
	try {
		window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...lenses]));
	} catch {
		// Preserve the working in-memory queue even when session storage is blocked.
	}
	setVersion((n) => n + 1);
}

/** Plain explicit desktop Board links opt in; fully specified URLs and phone links pass through. */
export function desktopBoardHref(href: string, account?: string): string {
	if (!account || !desktop() || BOARD_PATH.exec(href)?.[1] !== href) return href;
	version();
	load();
	const query = lenses.get(JSON.stringify([account, href]));
	return query ? `${href}?${query}` : href;
}
