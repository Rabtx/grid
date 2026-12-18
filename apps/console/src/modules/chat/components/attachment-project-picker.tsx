import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, onCleanup, Show } from "solid-js";

import { Button, CloseIcon, Dialog, FileIcon, Kbd, Palette } from "@/kit";
import { filesService } from "@/modules/projects";

function fileName(path: string): string {
	return path.split("/").pop() ?? path;
}

function fileDir(path: string): string {
	const parts = path.split("/");
	parts.pop();
	return parts.length > 0 ? parts.join("/") : "";
}

export function AttachmentProjectPicker(props: {
	open: boolean;
	project: string | null | undefined;
	token: () => string | null;
	onClose: () => void;
	onSelect: (path: string) => void;
}): JSX.Element {
	const [query, setQuery] = createSignal("");
	const [files, setFiles] = createSignal<string[]>([]);
	const [active, setActive] = createSignal<string | null>(null);
	const [loading, setLoading] = createSignal(false);

	let debounceTimer: ReturnType<typeof setTimeout> | undefined;
	let request = 0;
	const [problem, setProblem] = createSignal<string | null>(null);
	let cachedProject = "";
	let cachedFiles: string[] = [];

	onCleanup(() => {
		if (debounceTimer) clearTimeout(debounceTimer);
		request++;
	});

	async function loadFiles(slug: string, q: string, mine: number): Promise<void> {
		const token = props.token();
		if (!token) {
			setLoading(false);
			setProblem("Sign in again to load project files.");
			return;
		}
		try {
			const res = await filesService.search(token, slug, q);
			if (mine !== request) return;
			const list = res ?? [];
			if (slug !== cachedProject) {
				cachedProject = slug;
				cachedFiles = list;
			} else if (!q && list.length > 0) {
				cachedFiles = list;
			}
			setFiles(list);
			setActive(list[0] ?? null);
		} catch {
			if (mine !== request) return;
			setProblem(
				cachedProject === slug && cachedFiles.length
					? "Could not refresh files. Showing saved results."
					: "Could not load project files.",
			);
			if (cachedProject === slug && cachedFiles.length > 0) {
				const lower = q.toLowerCase();
				const filtered = cachedFiles.filter((f) => f.toLowerCase().includes(lower));
				setFiles(filtered);
				setActive(filtered[0] ?? null);
			} else {
				setFiles([]);
				setActive(null);
			}
		} finally {
			if (mine === request) setLoading(false);
		}
	}

	createEffect(
		() => [props.open, props.project, query()] as const,
		([open, project, q]) => {
			const mine = ++request;
			if (debounceTimer) clearTimeout(debounceTimer);
			setProblem(null);
			if (!open || !project) {
				setLoading(false);
				setQuery("");
				setFiles([]);
				setActive(null);
				return;
			}
			if (cachedProject === project && cachedFiles.length > 0) {
				const lower = q.toLowerCase();
				const filtered = cachedFiles.filter((f) => f.toLowerCase().includes(lower));
				setFiles(filtered);
				setActive(filtered[0] ?? null);
			}
			setLoading(true);
			debounceTimer = setTimeout(() => {
				void loadFiles(project, q, mine);
			}, 150);
		},
	);

	function choose(path: string): void {
		props.onSelect(path);
		props.onClose();
	}

	return (
		<Dialog open={props.open} onClose={props.onClose} title="Add from project" bare width="36rem">
			<Show when={props.open}>
				<section class="chat-project-files" aria-label="Project files">
					<header class="chat-files-heading md:hidden">
						<div>
							<h2>Add from project</h2>
							<p>{props.project}</p>
						</div>
						<button
							type="button"
							class="focus-ring"
							aria-label="Close project files"
							onClick={props.onClose}
						>
							<CloseIcon size="md" />
						</button>
					</header>
					<Show when={problem()}>
						{(message) => (
							<output class="chat-file-problem">
								<span>{message()}</span>
								<Button
									size="sm"
									variant="secondary"
									onClick={() => {
										const project = props.project;
										if (!project) return;
										setProblem(null);
										setLoading(true);
										void loadFiles(project, query(), ++request);
									}}
								>
									Retry
								</Button>
							</output>
						)}
					</Show>
					<Palette
						autofocus={typeof matchMedia === "function" && matchMedia("(pointer: fine)").matches}
						query={query()}
						onQuery={setQuery}
						placeholder="Search files by path or name…"
						items={files().map((file) => ({
							id: file,
							icon: <FileIcon size="sm" />,
							label: fileName(file),
							hint: fileDir(file) || undefined,
						}))}
						active={active()}
						onActive={setActive}
						onPick={choose}
						empty={
							loading()
								? "Searching…"
								: problem()
									? ""
									: query()
										? "No files match your search."
										: "No project files yet."
						}
						footer={
							<>
								<Kbd>Esc</Kbd>
								<span>Close</span>
							</>
						}
					/>
				</section>
			</Show>
		</Dialog>
	);
}
