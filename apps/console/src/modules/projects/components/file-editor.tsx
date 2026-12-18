import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, onSettled, Show, untrack } from "solid-js";

import { useAuth } from "@/modules/auth";
import { localStore } from "@/lib/local-store";
import { placementsStore } from "@/modules/environments";
import {
	Button,
	CloseIcon,
	CodeEditor,
	ConfirmDialog,
	DiffCard,
	Dialog,
	IconButton,
	notify,
	Segmented,
	Spinner,
} from "@/kit";
import { diffLines } from "@/kit/diff";
import { ScreenState } from "@/kit/screen-state";

import { filesService, isFileConflict, type ProjectFileContent } from "../services/files.service";

/** Which of the two views the editor shows: the text, or the changes against what was read. */
type View = "text" | "changes";

/**
 * A project file, open for editing. The text is the kit's editor, which loads only now — reading
 * a file never pulls an editor down — and a save goes to the runner carrying the version the text
 * was read at, so a file that changed in the meantime is refused rather than overwritten. That
 * refusal is a question, not an error: take the file from disk, or put this edit on top of it.
 *
 * The draft lives here, so leaving is this component's business: unsaved changes are confirmed
 * before they are thrown away, and the browser is warned too.
 */
export function FileEditor(props: {
	slug: string;
	/** The file as it was read: the text to edit, and the version a save is based on. */
	file: ProjectFileContent;
	/** Tell the tree this file has unsaved changes, so its row carries a dirty dot. */
	onDirty: (dirty: boolean) => void;
	/** The file as a save or a reload left it, so the reader (and the next edit) starts from it. */
	onSaved?: (file: ProjectFileContent) => void;
	/** Leave editing. */
	onClose: () => void;
}): JSX.Element {
	const auth = useAuth();
	/**
	 * The file's text as it is last known to be on disk: what it was read as, and whatever a save
	 * or a reload last confirmed. The draft is compared against this, and so is the Changes view —
	 * "unsaved" means "differs from what is on disk", not "differs from what was opened".
	 */
	const [onDisk, setOnDisk] = createSignal(untrack(() => props.file.text ?? ""));
	const [draft, setDraft] = createSignal(untrack(() => props.file.text ?? ""));
	const [view, setView] = createSignal<View>("text");
	const [saving, setSaving] = createSignal(false);
	const [error, setError] = createSignal<string | null>(null);
	const [conflict, setConflict] = createSignal<string | null>(null);
	const [leaving, setLeaving] = createSignal(false);
	/** The version the next save is based on; a reload or an overwrite moves it. */
	const [base, setBase] = createSignal(untrack(() => props.file.hash));
	/** Bumped to push text into the editor from outside: a reload, or a save. */
	const [revision, setRevision] = createSignal(0);

	const dirty = () => draft() !== onDisk();
	// A memo, so the diff is worked out in a tracking scope rather than while the view is drawn.
	const changes = createMemo(() => diffLines(onDisk(), draft()));

	// Another file arrives, or a re-read while nothing is unsaved: the draft follows it. A re-read
	// of the same file never replaces an edit still being made.
	let alive = true;
	let busy = false;
	const identity = () =>
		JSON.stringify([
			localStore.version(),
			placementsStore.scopeOf(props.slug),
			props.slug,
			props.file.path,
		]);
	const isCurrent = (started: string) => alive && identity() === started;
	let shown = untrack(() =>
		JSON.stringify([placementsStore.environmentOf(props.slug), props.slug, props.file.path]),
	);
	createEffect(
		() =>
			[
				props.slug,
				props.file.path,
				props.file.text,
				props.file.hash,
				placementsStore.environmentOf(props.slug),
			] as const,
		([slug, path, text, hash, environment]) => {
			if (text === null) return;
			const next = JSON.stringify([environment, slug, path]);
			if (next === shown && untrack(dirty)) return;
			if (next !== shown) {
				busy = false;
				props.onDirty(false);
				setSaving(false);
				setError(null);
				setConflict(null);
				setLeaving(false);
				setRevision((count) => count + 1);
			}
			shown = next;
			setOnDisk(text);
			setDraft(text);
			setBase(hash);
		},
	);

	// Unsaved work belongs to the browser tab too, so closing it asks first.
	createEffect(
		() => dirty(),
		(unsaved) => {
			if (!unsaved) return;
			const warn = (event: BeforeUnloadEvent) => event.preventDefault();
			window.addEventListener("beforeunload", warn);
			return () => window.removeEventListener("beforeunload", warn);
		},
	);

	// Unmounted with a draft (another file, a route change): the tree's dirty dot goes with it.
	onSettled(() => () => {
		alive = false;
		props.onDirty(false);
	});

	function change(text: string): void {
		setDraft(text);
		props.onDirty(text !== onDisk());
	}

	/** Read the file, so an edit can be checked against a version that is really on disk. */
	async function current(): Promise<ProjectFileContent | null> {
		const token = auth.token();
		if (!token) return null;
		const started = identity();
		try {
			const file = await filesService.read(token, props.slug, props.file.path);
			return isCurrent(started) ? file : null;
		} catch (cause) {
			if (!isCurrent(started)) return null;
			setError(cause instanceof Error ? cause.message : "Could not read this file again");
			return null;
		}
	}

	/** Put the draft back, onto the version it was based on. */
	async function save(against = base()): Promise<boolean> {
		const token = auth.token();
		if (!token || busy || !dirty() || !against) return false;
		const started = identity();
		const submitted = draft();
		const name = props.file.name;
		busy = true;
		setSaving(true);
		setError(null);
		try {
			const saved = await filesService.save(token, props.slug, props.file.path, submitted, against);
			if (!isCurrent(started)) return false;
			const written = saved.text ?? submitted;
			// The saved base moves forward, but typing done while waiting remains unsaved.
			const unchanged = draft() === submitted;
			setOnDisk(written);
			if (unchanged) {
				setDraft(written);
				setRevision((count) => count + 1);
			}
			setBase(saved.hash);
			props.onDirty(!unchanged && draft() !== written);
			props.onSaved?.({ ...saved, text: written });
			notify({ title: `Saved ${name}` });
			return true;
		} catch (cause) {
			if (!isCurrent(started)) return false;
			if (isFileConflict(cause)) setConflict(cause.message);
			else setError(cause instanceof Error ? cause.message : "Could not save this file");
			return false;
		} finally {
			if (isCurrent(started)) {
				busy = false;
				setSaving(false);
			}
		}
	}

	/** Read the file again and show it, throwing this edit away. */
	async function reload(): Promise<void> {
		if (busy) return;
		const started = identity();
		busy = true;
		setSaving(true);
		setConflict(null);
		try {
			const fresh = await current();
			if (!fresh) return;
			if (fresh.text === null) {
				setError("This file is no longer a text file");
				return;
			}
			setOnDisk(fresh.text);
			setDraft(fresh.text);
			setBase(fresh.hash);
			setRevision((count) => count + 1);
			props.onDirty(false);
			props.onSaved?.(fresh);
			notify({ title: `Reloaded ${props.file.name}` });
		} finally {
			if (isCurrent(started)) {
				busy = false;
				setSaving(false);
			}
		}
	}

	/**
	 * Put this edit on top of whatever is on disk now. The file is read first, so the save is
	 * still checked against a real version rather than forced: if it moves again, the question is
	 * asked once more.
	 */
	async function overwrite(): Promise<void> {
		if (busy) return;
		const started = identity();
		busy = true;
		setSaving(true);
		const fresh = await current();
		if (!isCurrent(started)) return;
		busy = false;
		setSaving(false);
		if (!fresh?.hash) {
			// No file means `current` already said why; a file without a hash is not text any more.
			if (fresh) setError("This file is no longer a text file");
			return;
		}
		setConflict(null);
		setSaving(false);
		await save(fresh.hash);
	}

	function close(): void {
		if (dirty()) setLeaving(true);
		else props.onClose();
	}

	return (
		<>
			<div class="project-editor-toolbar">
				<Segmented<View>
					size="sm"
					label="File view"
					options={[
						{ value: "text", label: "Text" },
						{ value: "changes", label: "Changes" },
					]}
					value={view()}
					onChange={setView}
				/>
				<div class="flex min-w-0 flex-wrap items-center gap-2">
					<output class="project-record-meta" aria-label={dirty() ? "Unsaved changes" : undefined}>
						{saving() ? "Saving…" : dirty() ? "Unsaved changes" : "No unsaved changes"}
					</output>
					<Button
						class="project-record-touch"
						size="sm"
						variant="primary"
						disabled={!dirty() || saving()}
						icon={saving() ? <Spinner label="Saving" /> : undefined}
						onClick={() => void save()}
					>
						Save
					</Button>
					<IconButton
						class="project-record-touch"
						size="sm"
						label="Close the editor"
						onClick={close}
					>
						<CloseIcon />
					</IconButton>
				</div>
			</div>
			<Show when={error()}>
				{(text) => (
					<div class="px-gutter">
						<ScreenState
							kind="error"
							title="File was not saved"
							variant="compact"
							description={text()}
						/>
					</div>
				)}
			</Show>
			<Show when={view() === "text"}>
				<CodeEditor
					value={draft()}
					path={props.file.path}
					revision={revision()}
					placeholder="This file is empty."
					onChange={change}
					onSave={() => void save()}
				/>
			</Show>
			<Show when={view() === "changes"}>
				<div class="min-h-0 flex-1 overflow-auto overscroll-contain p-3 pb-safe">
					<Show
						when={dirty()}
						fallback={
							<ScreenState
								kind="empty"
								variant="detail"
								title="No unsaved changes"
								description="Edits appear here compared with the version saved on disk."
							/>
						}
					>
						<DiffCard path={props.file.path} lines={changes()} />
					</Show>
				</div>
			</Show>
			<Show when={leaving()}>
				<ConfirmDialog
					open
					onClose={() => setLeaving(false)}
					onConfirm={props.onClose}
					title="Leave without saving?"
					description={`${props.file.name} has changes that are not saved. Leaving now throws them away.`}
					confirm="Discard changes"
					danger
				/>
			</Show>
			<Show when={conflict()}>
				{(text) => (
					<Dialog
						open
						onClose={() => setConflict(null)}
						title="This file changed on disk"
						description={text()}
						width="28rem"
						footer={
							<>
								<Button onClick={() => void reload()} disabled={saving()}>
									Reload from disk
								</Button>
								<Button variant="danger" onClick={() => void overwrite()} disabled={saving()}>
									Overwrite
								</Button>
							</>
						}
					>
						<p class="text-body text-fg-muted">
							Your edit has not been written. Reload from disk discards your edit. Overwrite
							replaces the current file with your edit.
						</p>
					</Dialog>
				)}
			</Show>
		</>
	);
}
