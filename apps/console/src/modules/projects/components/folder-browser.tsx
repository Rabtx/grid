import type { JSX } from "@solidjs/web";
import { createSignal, For, onSettled, Show, untrack } from "solid-js";

import {
	Alert,
	BackIcon,
	Badge,
	Button,
	FolderIcon,
	Input,
	ListCard,
	ListRow,
	Row,
	Skeleton,
	Stack,
	Text,
} from "@/kit";
import { useAuth } from "@/modules/auth";

import { type FolderListing, foldersService } from "../services/folders.service";

function shortPath(path: string, home: string): string {
	return path === home ? "~" : path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/**
 * Browse folders on a machine — this one, or an environment through `scope` — from a phone as
 * well as the desktop, and pick one. Starts in the usual projects folder (or home), marks git
 * repositories, and takes a typed path to jump anywhere.
 */
export function FolderBrowser(props: {
	start?: string;
	/** The machine to browse (`placementsStore`/`scopeFor`); empty for this one. */
	scope?: string;
	actionLabel: string;
	onPick: (path: string) => void;
}): JSX.Element {
	const auth = useAuth();
	const [listing, setListing] = createSignal<FolderListing | null>(null);
	const [error, setError] = createSignal<string | null>(null);
	const [typed, setTyped] = createSignal("");
	const [opening, setOpening] = createSignal(false);
	let request = 0;

	async function open(path?: string): Promise<"opened" | "failed" | "superseded"> {
		const token = auth.token();
		if (!token) return "superseded";
		const turn = ++request;
		setOpening(true);
		setError(null);
		try {
			const next = await foldersService.list(token, path, props.scope ?? "");
			if (turn !== request) return "superseded";
			setListing(next);
			setTyped(shortPath(next.path, next.home));
			return "opened";
		} catch (cause) {
			if (turn !== request) return "superseded";
			setError(cause instanceof Error ? cause.message : "Could not open that folder");
			return "failed";
		} finally {
			if (turn === request) setOpening(false);
		}
	}

	// Where to start, read once here: a caller's conditional `start` is a memo the first time it
	// is read, and `onSettled` may not create one (doing so halts the whole console).
	const start = untrack(() => props.start);
	onSettled(() => {
		// The usual place for code first; home when there is no such folder.
		void open(start ?? "~/Projects").then((result) => {
			if (result === "failed" && start !== "~") void open("~");
		});
	});

	return (
		<Stack gap={2} class="min-h-0">
			<form
				onSubmit={(event) => {
					event.preventDefault();
					void open(typed());
				}}
			>
				<Row gap={2}>
					<Input
						value={typed()}
						onInput={(event) => setTyped(event.currentTarget.value)}
						aria-label="Folder path"
						autocapitalize="off"
						autocomplete="off"
						spellcheck={false}
						enterkeyhint="go"
						class="min-w-0 flex-1 font-mono"
					/>
					<Button type="submit">Go</Button>
				</Row>
			</form>
			<Show when={error()}>{(message) => <Alert tone="danger" title={message()} />}</Show>
			<Show
				when={listing()}
				fallback={
					<Show when={!error()}>
						<Stack gap={1.5}>
							<Skeleton class="h-10" />
							<Skeleton class="h-10" />
							<Skeleton class="h-10" />
						</Stack>
					</Show>
				}
			>
				{(current) => (
					<>
						<ListCard class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
							<div class="flex flex-col gap-px p-1">
								<Show when={current().parent}>
									{(parent) => (
										<ListRow
											icon={<BackIcon size="sm" />}
											title={`Up to ${shortPath(parent(), current().home)}`}
											onClick={() => void open(parent())}
										/>
									)}
								</Show>
								<Show
									when={current().folders.length > 0}
									fallback={
										<Text tone="faint" class="px-3 py-6 text-center">
											No folders in here.
										</Text>
									}
								>
									<For each={current().folders}>
										{(folder) => (
											<ListRow
												icon={<FolderIcon size="sm" />}
												title={folder.name}
												trailing={folder.git ? <Badge>git</Badge> : undefined}
												onClick={() => void open(folder.path)}
											/>
										)}
									</For>
								</Show>
							</div>
						</ListCard>
						<Button
							variant="primary"
							size="lg"
							class="w-full"
							disabled={opening() || !!error()}
							onClick={() => props.onPick(current().path)}
						>
							{opening()
								? "Opening folder…"
								: `${props.actionLabel} ${shortPath(current().path, current().home)}`}
						</Button>
					</>
				)}
			</Show>
		</Stack>
	);
}
