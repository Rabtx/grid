import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";

import { ScreenState } from "@/kit/screen-state";
import { useTerminalAccess } from "@/modules/workspaces";
import { useAuth } from "@/modules/auth";
import { terminalsService } from "@/modules/terminal/services/terminals.service";
import {
	Button,
	button,
	EmptyState,
	ExternalIcon,
	IconButton,
	iconButton,
	LivePreview,
	RestoreIcon,
	Segmented,
	Text,
} from "@/kit";

import { previewUrl } from "../lib/preview";
import { type ThreadPlace, threadTerminals } from "../stores/thread-terminals";

/** How often the pane asks what the thread's shell is serving, while it shows. */
const PORTS_EVERY_MS = 4000;

/**
 * What the thread's terminal serves (a dev server it started), shown in place. The ports come
 * from the runner, which watches the shell; nothing is guessed. A page that refuses to be framed,
 * or a plain-http server under an https Grid, is opened in its own tab instead.
 */
function AllowedPreviewPane(props: {
	place: ThreadPlace;
	active: boolean;
	/** Open the terminal tab: where a dev server is started. */
	onShowTerminal: () => void;
}): JSX.Element {
	const auth = useAuth();
	const [ports, setPorts] = createSignal<number[]>([]);
	const [checked, setChecked] = createSignal(false);
	const [problem, setProblem] = createSignal<string | null>(null);
	let generation = 0;
	let reading = false;
	let previousPlace = "";
	const [chosen, setChosen] = createSignal<number | null>(null);
	const [reload, setReload] = createSignal(0);
	const port = createMemo(() => {
		const list = ports();
		const wanted = chosen();
		return wanted !== null && list.includes(wanted) ? wanted : (list[0] ?? null);
	});
	const target = createMemo(() => {
		const current = port();
		return current === null ? null : previewUrl(window.location, current);
	});

	async function look(): Promise<void> {
		const token = auth.token();
		if (!token || reading) return;
		reading = true;
		const mine = ++generation;
		try {
			// The thread's own shell: the same one the terminal tab shows, opened if it is not yet.
			const terminal = await threadTerminals.ensure(token, props.place);
			const list = await terminalsService.list(token, props.place.environment, true);
			if (mine !== generation) return;
			const session = list.find((item) => item.id === terminal.id);
			setPorts([...(session?.status?.ports ?? [])].sort((a, b) => a - b));
			setProblem(null);
			setChecked(true);
		} catch (cause) {
			if (mine === generation)
				setProblem(cause instanceof Error ? cause.message : "Could not read the preview ports.");
		} finally {
			if (mine === generation) reading = false;
		}
	}

	createEffect(
		() => [props.active, props.place.thread, props.place.environment, props.place.cwd] as const,
		([active, thread, environment, cwd]) => {
			const key = JSON.stringify([thread, environment, cwd]);
			if (key !== previousPlace) {
				previousPlace = key;
				setPorts([]);
				setChosen(null);
				setProblem(null);
				setChecked(false);
			}
			if (!active) return;
			void look();
			const timer = setInterval(() => void look(), PORTS_EVERY_MS);
			onCleanup(() => {
				generation++;
				reading = false;
				clearInterval(timer);
			});
		},
	);

	return (
		<div class="tool-pane-body">
			<Show when={problem()}>
				{(message) => (
					<div class="tool-pane-state">
						<ScreenState
							kind="error"
							variant="compact"
							title={target() ? "Preview updates paused" : "Could not load the preview"}
							description={message()}
							action={
								<Button size="sm" onClick={() => void look()}>
									Retry
								</Button>
							}
						/>
					</div>
				)}
			</Show>
			<Show
				when={target()}
				fallback={
					<Show when={!problem()}>
						<div class="tool-pane-state">
							<Show
								when={checked()}
								fallback={
									<ScreenState
										kind="loading"
										variant="compact"
										title="Checking preview ports"
										description="Looking at this thread’s terminal."
									/>
								}
							>
								<ScreenState
									kind="empty"
									title="Nothing to preview yet"
									description="Run a dev server in this thread’s terminal. Its preview appears here."
									action={
										<Button size="sm" onClick={() => props.onShowTerminal()}>
											Open the terminal
										</Button>
									}
								/>
							</Show>
						</div>
					</Show>
				}
			>
				{(page) => (
					<>
						<div class="tool-pane-toolbar tool-preview-toolbar shrink-0">
							<Show when={ports().length > 1}>
								<Segmented
									label="Port"
									size="sm"
									options={ports().map((value) => ({ value: String(value), label: `:${value}` }))}
									value={String(port())}
									onChange={(value) => setChosen(Number(value))}
								/>
							</Show>
							<Text
								size="caption"
								tone="subtle"
								truncate
								class="tool-preview-address min-w-0 flex-1 font-mono"
							>
								{page().href}
							</Text>
							<IconButton label="Reload" size="xs" onClick={() => setReload((count) => count + 1)}>
								<RestoreIcon size="sm" />
							</IconButton>
							<a
								href={page().href}
								target="_blank"
								rel="noopener noreferrer"
								aria-label="Open in a new tab"
								data-tooltip="Open in a new tab"
								class={iconButton({ size: "xs" })}
							>
								<ExternalIcon size="sm" />
							</a>
						</div>
						<Show
							when={page().frameable}
							fallback={
								<div class="grid flex-1 place-items-center">
									<EmptyState
										icon={<ExternalIcon />}
										title="Opens in its own tab"
										description="Grid is on https and this server is plain http, so the browser will not show it inside the page."
										action={
											<a
												href={page().href}
												target="_blank"
												rel="noopener noreferrer"
												class={button({ size: "sm" })}
											>
												Open {page().host}
											</a>
										}
									/>
								</div>
							}
						>
							<For each={[reload()]}>
								{() => <LivePreview title={`Preview of ${page().host}`} src={page().href} />}
							</For>
						</Show>
					</>
				)}
			</Show>
		</div>
	);
}

/** Looking up a thread's ports uses its terminal. Match Terminal's existing role gate. */
export function PreviewPane(props: Parameters<typeof AllowedPreviewPane>[0]): JSX.Element {
	const allowed = useTerminalAccess();
	return (
		<Show
			when={allowed()}
			fallback={
				<div class="tool-pane-state">
					<ScreenState
						kind="empty"
						title="Preview needs terminal access"
						description="This role cannot open the thread’s terminal. Ask your workspace owner for access."
					/>
				</div>
			}
		>
			<AllowedPreviewPane {...props} />
		</Show>
	);
}
