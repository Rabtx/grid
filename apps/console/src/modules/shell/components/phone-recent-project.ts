import { createEffect, untrack } from "solid-js";

import { now } from "@/lib/clock";
import { useAuth } from "@/modules/auth";
import { snoozed } from "@/modules/chat/lib/snooze";
import { threadsStore } from "@/modules/chat/stores/threads";
import { placementsStore } from "@/modules/environments";
import { useWorkspace } from "@/modules/projects";

/** Both phone entry points use the same scoped live session list and honor Snooze. */
export function usePhoneRecentProject(enabled: () => boolean) {
	const workspace = useWorkspace();
	const auth = useAuth();
	const slug = () => workspace.currentSlug();
	const load = async () => {
		const token = untrack(auth.token);
		const project = untrack(slug);
		if (!project || !token) return;
		await placementsStore.load(token);
		if (untrack(auth.token) === token && untrack(slug) === project) {
			await threadsStore.load(token, project);
		}
	};

	createEffect(
		() => (enabled() ? ([slug(), auth.token()] as const) : null),
		(context) => {
			if (context?.[0] && context[1]) void load();
		},
	);

	return {
		slug,
		loaded: () => Boolean(slug() && threadsStore.loaded(slug()!)),
		error: () => (slug() ? threadsStore.error(slug()!) : null),
		thread: () =>
			slug() ? threadsStore.threads(slug()!).find((thread) => !snoozed(thread, now())) : undefined,
		retry: load,
	};
}
