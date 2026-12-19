import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Loading, Show } from "solid-js";

import { ScreenState } from "@/kit/screen-state";
import { workspaceHref } from "@/lib/active-workspace";
import { now } from "@/lib/clock";
import { useAuth } from "@/modules/auth";
import { composerDrafts } from "@/modules/chat/stores/composer-drafts";
import { inboxStore } from "@/modules/inbox";
import { useWorkspace } from "@/modules/projects";
import { ShellSlot } from "@/modules/shell";
import { FigmaPhoneGlyph } from "@/modules/shell/components/figma-phone-glyph";
import { usePhoneRecentProject } from "@/modules/shell/components/phone-recent-project";
import { phoneNewThreadPath, phoneThreadsPath } from "@/modules/shell/lib/figma-phone-routes";
import { MicButton } from "@/modules/voice";

import { greeting } from "../lib/today";

export function FigmaPhoneHome(): JSX.Element {
	const auth = useAuth();
	const workspace = useWorkspace();
	const recent = usePhoneRecentProject(() => true);
	const navigate = useNavigate();
	const recentPath = (id: string) =>
		`/chat/${encodeURIComponent(recent.slug() ?? "")}/${encodeURIComponent(id)}`;
	const waiting = (id: string) =>
		inboxStore
			.items()
			.some(
				(item) => item.readAt === null && item.url === recentPath(id) && item.kind === "approval",
			);

	return (
		<div class="grid-figma-home">
			<ShellSlot name="heading">
				<span class="grid-figma-wordmark">Grid</span>
			</ShellSlot>
			<header class="grid-figma-greeting">
				<h1>
					{greeting(new Date(now()))}
					{auth.user()?.username ? `, ${auth.user()?.username}` : ""}
				</h1>
				<p>What should we build?</p>
			</header>
			<Loading
				fallback={<ScreenState kind="loading" title="Loading recent work…" variant="compact" />}
			>
				<section aria-label="Continue working" class="grid-figma-home-recent">
					<header>
						<h2>Continue working</h2>
						<a class="focus-ring" href={workspaceHref(phoneThreadsPath(recent.slug()))}>
							All threads
						</a>
					</header>
					<Show when={recent.thread()}>
						{(thread) => (
							<a class="grid-figma-resume focus-ring" href={workspaceHref(recentPath(thread().id))}>
								<strong>{thread().title}</strong>
								<span>
									<Show when={waiting(thread().id)}>
										<FigmaPhoneGlyph name="review-dot" signal />
									</Show>
									{workspace.currentProject()?.name}
									{waiting(thread().id) ? " · Awaiting review" : ""}
								</span>
							</a>
						)}
					</Show>
					<Show when={!recent.thread()}>
						<Show
							when={recent.slug()}
							fallback={
								<a class="grid-figma-home-note focus-ring" href={workspaceHref("/home/projects")}>
									Open a project to start a thread.
								</a>
							}
						>
							<Show
								when={recent.error()}
								fallback={
									<p class="grid-figma-home-note">
										{recent.loaded() ? "No recent threads yet." : "Loading recent threads…"}
									</p>
								}
							>
								<button
									type="button"
									class="grid-figma-home-note focus-ring"
									onClick={() => void recent.retry()}
								>
									Could not load recent threads. Retry
								</button>
							</Show>
						</Show>
					</Show>
				</section>
			</Loading>
			<div class="grid-figma-home-composer" aria-label="Start a thread">
				<a
					class="grid-figma-composer-action focus-ring"
					href={workspaceHref(phoneNewThreadPath(recent.slug(), "attach"))}
					aria-label="Start a thread with an attachment"
				>
					<FigmaPhoneGlyph name="home-add" />
				</a>
				<a
					class="grid-figma-home-ask focus-ring"
					href={workspaceHref(phoneNewThreadPath(recent.slug(), "composer"))}
				>
					Ask Grid
				</a>
				<Show
					when={recent.slug()}
					fallback={
						<a
							class="grid-figma-composer-action focus-ring"
							href={workspaceHref("/home/projects")}
							aria-label="Choose a project for voice input"
						>
							<FigmaPhoneGlyph name="home-mic" />
						</a>
					}
				>
					{(slug) => (
						<MicButton
							class="grid-figma-composer-action focus-ring"
							icon={<FigmaPhoneGlyph name="home-mic" />}
							target={() => {
								const project = slug();
								const user = auth.user()?.id;
								const slot = `new:${project}`;
								return {
									label: "New thread draft",
									floatingMic: false,
									focus: () => {},
									insert: (text) => {
										if (auth.user()?.id !== user) return;
										const prev = composerDrafts.read(slot).trimEnd();
										composerDrafts.save(slot, [prev, text].filter(Boolean).join(" "));
										navigate(phoneNewThreadPath(project, "composer"));
									},
								};
							}}
						/>
					)}
				</Show>
			</div>
		</div>
	);
}
