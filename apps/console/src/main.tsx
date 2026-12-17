import { render } from "@solidjs/web";

import { Toasts, TooltipLayer } from "./kit";

import { App } from "./app";
import { urlWithWorkspace } from "./lib/active-workspace";
import { installScaleShortcuts, restoreAppearance } from "./lib/appearance";
import { restoreBackdrop } from "./lib/backdrop";
import { installKeybindings } from "./lib/keybindings";
import { loadFileIcons } from "./lib/file-icons";
import { installTouchGuards } from "./lib/touch-guards";
import { registerServiceWorker } from "./pwa/register";
import "./styles/global.css";
import "./modules/projects/project-mobile.css";

const root = document.getElementById("root");
if (!root) throw new Error("index.html is missing the #root element");

restoreAppearance();
// The background image lives in IndexedDB: it arrives a moment after the first paint.
void restoreBackdrop();
installKeybindings();
installScaleShortcuts();
installTouchGuards();
void loadFileIcons();
registerServiceWorker();

// A page opened without its workspace (`/`, an old link) moves to its workspace URL first.
const moved = urlWithWorkspace();
if (moved) {
	window.location.replace(moved);
} else {
	try {
		render(
			() => (
				<>
					<App />
					<Toasts />
					<TooltipLayer />
				</>
			),
			root,
		);
	} finally {
		// The app has drawn its first frame (or failed to): the static splash steps aside.
		requestAnimationFrame(() => document.getElementById("boot")?.remove());
	}
}
