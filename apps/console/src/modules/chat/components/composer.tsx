import UserGroupIcon from "@hugeicons/core-free-icons/UserGroupIcon";
import type { JSX } from "@solidjs/web";
import { useParams } from "@solidjs/router";
import {
	createEffect,
	createMemo,
	createSignal,
	createUniqueId,
	For,
	onSettled,
	Show,
	untrack,
} from "solid-js";

import { useCommand } from "@/lib/keybindings";
import { useAuth } from "@/modules/auth";
import { placementsStore } from "@/modules/environments";
import { useWorkspace } from "@/modules/projects";
import { dictation, insertIntoField, MicButton, registerDictationTarget } from "@/modules/voice";
import {
	AttachIcon,
	Attachment,
	CloseIcon,
	MicIcon,
	SettingsIcon,
	CameraIcon,
	CheckIcon,
	EditIcon,
	Icon,
	FolderIcon,
	ImageIcon,
	Menu,
	type MenuGroup,
	type MenuItem,
	type PopoverControl,
	MIC_BUTTON,
	PlusIcon,
	PROMPT_FIELD,
	PROMPT_ADD,
	PromptBox,
	PromptHighlights,
	Row,
	SEND_BUTTON,
	SendIcon,
	SpinnerIcon,
	STEER_BUTTON,
	STOP_BUTTON,
	WorkingRing,
	StopSquareIcon,
	TerminalIcon,
	Text,
	UploadIcon,
	VoiceBar,
} from "@/kit";

import {
	appendProjectReferences,
	isImageFile,
	validateIncomingFiles,
	type AttachedFile,
} from "../lib/attachments";
import { promptParts } from "../lib/prompt-tokens";
import { AttachGlyph, ThreadGlyph } from "./thread-glyph";
import { type SlashCommand, useSlashCommands } from "../lib/slash-commands";
import { useFileMentions } from "../lib/use-file-mentions";
import { chatService } from "../services/chat.service";
import { composerDrafts } from "../stores/composer-drafts";
import { AttachmentPreviewDialog } from "./attachment-preview-dialog";
import { AttachmentProjectPicker } from "./attachment-project-picker";
import { FileMentionPopup } from "./file-mention-popup";
import { SlashMenu } from "./slash-menu";

/** Put text in the composer from outside it: a suggestion picked on the new-chat screen. */
export type ComposerControl = { fill: (text: string) => void };

/** What the field asks for until the caller says otherwise. */
const PLACEHOLDER = "Ask, build, / for commands, @ for references…";

/** How many lines the field grows to before it scrolls. */
const MAX_LINES = 5;

// A tap must activate the button on release, not focus the toolbar first: that can
// resize the keyboard viewport (and move the button out from under the finger).
// Mouse, keyboard and assistive-technology activation retain their usual behavior.
function keepTouchFocus(event: PointerEvent): void {
	if (event.pointerType === "touch" && event.isPrimary) event.preventDefault();
}

const isTouchDevice = () => {
	if (typeof window === "undefined") return false;
	if (typeof navigator !== "undefined" && (navigator.maxTouchPoints ?? 0) > 0) return true;
	if (typeof window.matchMedia === "function") {
		return window.matchMedia("(pointer: coarse)").matches;
	}
	return false;
};

/**
 * Where a message is written. Enter sends on a physical keyboard (Shift+Enter for a new line);
 * on a phone Enter is a new line and the send button sends. While the agent works, a message
 * waits in the queue for the turn to end, Steer (⌘/Ctrl+Enter) sends it into the turn now, and
 * the stop button stops it. A text field, so voice input lands here with no extra wiring.
 */
export function Composer(props: {
	/** Shares the shell's breakpoint; desktop keeps its persistent settings shelf. */
	phone?: boolean;
	/** A phone preview may open this same editor or its real attachment sheet. */
	initialFocus?: string;
	phoneReply?: boolean;
	placeholder?: string;
	running: boolean;
	disabled?: boolean;
	sessionId?: string;
	scope?: string;
	/**
	 * Send the text; return false to keep the draft (e.g. the link is down). `steer` sends it into
	 * the turn going on rather than queueing it for after.
	 */
	onSend: (text: string, files: File[], steer?: boolean) => boolean | Promise<boolean>;
	/** The agent cannot take a message mid-turn: steering stops its turn and starts the next. */
	steerRestarts?: boolean;
	onStop?: () => void;
	/** The toolbar's pickers: the model, on the right beside the mic. */
	controls?: JSX.Element;
	/** The desktop project conversation uses the approved reply glyphs. */
	desktopReply?: boolean;
	/**
	 * Attached above the card: the goal, a limit wait, the subagents, the queue and what the agent
	 * asks, as rows of the kit's composer banners.
	 */
	banners?: JSX.Element;
	/** Under the card: the branch, the mode, the context — what would crowd the toolbar. */
	dock?: JSX.Element;
	/**
	 * Start the thread as a crew: in the + menu, ticked while on. The thread's agent leads; it
	 * splits the work and hands each part to a worker thread of its own.
	 */
	crew?: { on: boolean; onToggle: () => void };
	/** Text to start with, e.g. a task a thread is started from. */
	initial?: string;
	/** The project slug, for file mentions autocomplete. */
	project?: string | null;
	/** Slash commands that apply here: Grid's, plus the agent's own. */
	commands?: readonly SlashCommand[];
	/** Run a picked or typed command; return false to keep the draft so it can be finished. */
	onCommand?: (command: SlashCommand, argument: string) => boolean;
	/** Hands over a way to fill the field from outside. */
	control?: (control: ComposerControl) => void;
	/**
	 * Where unsent text is kept on this device (`thread:<id>`, `new:<project>`), so closing the
	 * app or opening another chat does not lose it. Without it nothing is kept.
	 */
	draftKey?: string;
	/**
	 * Starts two lines tall, for a first message. Otherwise one line, as a reply in a thread:
	 * either way it grows with the text and goes back once the message is sent.
	 */
	roomy?: boolean;
}): JSX.Element {
	const auth = useAuth();
	const workspace = useWorkspace();
	const params = useParams<{ id?: string; project?: string }>();

	const [draft, setDraft] = createSignal(
		untrack(() => props.initial || (props.draftKey ? composerDrafts.read(props.draftKey) : "")),
	);
	// Unsent text is written to this device a moment after typing stops, and at once when the
	// composer goes (another chat) or the page does (closing the app).
	let keptFor = untrack(() => props.draftKey);
	// An upload or async send may settle after a project switch. Its result belongs to
	// the draft it started from, never the writing surface that replaced it.
	let draftGeneration = 0;
	let keepTimer: ReturnType<typeof setTimeout> | undefined;
	function keepNow(): void {
		if (keepTimer) clearTimeout(keepTimer);
		keepTimer = undefined;
		// The field itself: a signal written a moment ago still reads its old value (Solid 2 applies
		// writes on the next microtask), and closing can come right after a keystroke.
		if (keptFor) composerDrafts.save(keptFor, textarea?.value ?? untrack(draft));
	}
	function keepSoon(): void {
		if (!keptFor) return;
		if (keepTimer) clearTimeout(keepTimer);
		keepTimer = setTimeout(keepNow, 300);
	}
	onSettled(() => {
		const away = () => keepNow();
		window.addEventListener("pagehide", away);
		document.addEventListener("visibilitychange", away);
		return () => {
			keepNow();
			window.removeEventListener("pagehide", away);
			document.removeEventListener("visibilitychange", away);
		};
	});
	// The same composer for another place (the new-thread one, moving to another project): keep
	// what was typed for the old place and bring up the new place's draft.
	createEffect(
		() => props.draftKey,
		(key) => {
			if (key === keptFor) return;
			keepNow();
			keptFor = key;
			draftGeneration++;
			untrack(clearFiles);
			setProjectFiles([]);
			setFileError(null);
			setPreviewTarget(null);
			setProjectPickerOpen(false);
			setSettingsOpen(false);
			setSending(false);
			const text = key ? composerDrafts.read(key) : "";
			setDraft(text);
			if (textarea) {
				textarea.value = text;
				grow();
			}
		},
	);
	const [sending, setSending] = createSignal(false);
	const [settingsOpen, setSettingsOpen] = createSignal(false);
	const dockContent = createMemo(() => props.dock);
	const settingsId = createUniqueId();
	let settingsHeading: HTMLElement | undefined;
	let settingsPanel: HTMLElement | undefined;
	function dismissSettings(): void {
		settingsPanel?.hidePopover?.();
		setSettingsOpen(false);
		form?.querySelector<HTMLButtonElement>(".writing-add")?.focus({ preventScroll: true });
	}
	const hasMessage = () => Boolean(draft().trim() || files().length || projectFiles().length);
	const hasSendKey = () =>
		typeof window.matchMedia === "function" && window.matchMedia("(pointer: fine)").matches;
	const [files, setFiles] = createSignal<AttachedFile[]>([]);
	const [projectFiles, setProjectFiles] = createSignal<string[]>([]);
	const [fileError, setFileError] = createSignal<string | null>(null);
	const [isDraggingOver, setIsDraggingOver] = createSignal(false);
	const [projectPickerOpen, setProjectPickerOpen] = createSignal(false);
	const [previewTarget, setPreviewTarget] = createSignal<{
		name: string;
		size?: number;
		preview?: string;
	} | null>(null);

	let filePicker: HTMLInputElement | undefined;
	let photoPicker: HTMLInputElement | undefined;
	let cameraPicker: HTMLInputElement | undefined;
	let textarea: HTMLTextAreaElement | undefined;
	let form: HTMLFormElement | undefined;
	let addMenu: PopoverControl | undefined;
	let handledFocus = false;
	createEffect(
		() => [props.initialFocus, props.disabled] as const,
		([target, disabled]) => {
			if (handledFocus || (target !== "attach" && target !== "composer")) return;
			if (target === "composer" && disabled) return;
			const scheduled = requestAnimationFrame(() => {
				handledFocus = true;
				if (target === "attach") addMenu?.open();
				else textarea?.focus({ preventScroll: true });
			});
			return () => cancelAnimationFrame(scheduled);
		},
	);

	useCommand("composer.focus", () => {
		if (!textarea?.isConnected) return false;
		textarea.focus();
	});

	const projectSlug = () => props.project ?? workspace.currentSlug();
	const activeSessionId = () =>
		props.sessionId ?? (params.id && params.id !== "new" ? params.id : undefined);
	const activeScope = () => props.scope ?? placementsStore.scopeOf(projectSlug() ?? "");

	const hasPendingUploads = () => files().some((item) => item.status === "uploading");
	const hasUploadErrors = () => files().some((item) => item.status === "error");

	async function startUpload(entry: AttachedFile, token: string, sid: string): Promise<void> {
		const controller = new AbortController();
		entry.controller = controller;

		setFiles((current) =>
			current.map((item) =>
				item.id === entry.id
					? { ...item, status: "uploading", progress: 0, error: null, controller }
					: item,
			),
		);

		try {
			await chatService.uploadOne(token, sid, entry.file, activeScope(), {
				signal: controller.signal,
				onProgress: (percent) => {
					setFiles((current) =>
						current.map((item) => (item.id === entry.id ? { ...item, progress: percent } : item)),
					);
				},
			});
			setFiles((current) =>
				current.map((item) =>
					item.id === entry.id ? { ...item, status: "uploaded", progress: 100, error: null } : item,
				),
			);
		} catch (cause) {
			if (controller.signal.aborted) return;
			const message = cause instanceof Error ? cause.message : "Upload failed";
			setFiles((current) =>
				current.map((item) =>
					item.id === entry.id ? { ...item, status: "error", error: message } : item,
				),
			);
		}
	}

	function addFiles(incoming: File[]): void {
		if (sending() || props.disabled) return;
		const currentCount = files().length;
		const validation = validateIncomingFiles(incoming, currentCount);
		if (validation.error) {
			setFileError(validation.error);
			return;
		}
		setFileError(null);

		const newEntries: AttachedFile[] = validation.valid.map((file) => ({
			id: createUniqueId(),
			file,
			name: file.name,
			size: file.size,
			preview: isImageFile(file) ? URL.createObjectURL(file) : undefined,
			status: "idle",
			progress: 0,
			error: null,
		}));

		setFiles((current) => [...current, ...newEntries]);

		const token = auth.token();
		const sid = activeSessionId();
		if (token && sid) {
			for (const entry of newEntries) {
				void startUpload(entry, token, sid);
			}
		}
	}

	function removeFile(item: AttachedFile): void {
		if (item.controller) item.controller.abort();
		chatService.clearUpload(item.file);
		if (item.preview) URL.revokeObjectURL(item.preview);
		setFiles((current) => current.filter((entry) => entry.id !== item.id));
		if (fileError() && files().length <= 20) setFileError(null);
	}

	function retryFile(item: AttachedFile): void {
		const token = auth.token();
		const sid = activeSessionId();
		if (token && sid) {
			void startUpload(item, token, sid);
		}
	}

	function clearFiles(): void {
		for (const item of files()) {
			if (item.controller) item.controller.abort();
			chatService.clearUpload(item.file);
			if (item.preview) URL.revokeObjectURL(item.preview);
		}
		setFiles([]);
	}

	onSettled(() => () => {
		clearFiles();
	});

	// Global drop listener so dropping anywhere on the conversation window attaches files
	onSettled(() => {
		let dragCounter = 0;
		function onDragEnter(e: DragEvent) {
			if (e.dataTransfer?.types.includes("Files")) {
				dragCounter++;
				setIsDraggingOver(true);
			}
		}
		function onDragLeave(e: DragEvent) {
			if (e.dataTransfer?.types.includes("Files")) {
				dragCounter--;
				if (dragCounter <= 0) {
					dragCounter = 0;
					setIsDraggingOver(false);
				}
			}
		}
		function onDragOver(e: DragEvent) {
			if (e.dataTransfer?.types.includes("Files")) {
				e.preventDefault();
			}
		}
		function onDrop(e: DragEvent) {
			if (e.defaultPrevented) return;
			if (e.dataTransfer?.types.includes("Files")) {
				e.preventDefault();
				dragCounter = 0;
				setIsDraggingOver(false);
				const dropped = Array.from(e.dataTransfer?.files ?? []);
				if (dropped.length) addFiles(dropped);
			}
		}
		window.addEventListener("dragenter", onDragEnter);
		window.addEventListener("dragleave", onDragLeave);
		window.addEventListener("dragover", onDragOver);
		window.addEventListener("drop", onDrop);
		return () => {
			window.removeEventListener("dragenter", onDragEnter);
			window.removeEventListener("dragleave", onDragLeave);
			window.removeEventListener("dragover", onDragOver);
			window.removeEventListener("drop", onDrop);
		};
	});

	/** Take the field's new text, growing the box with it. */
	function accept(next: string): void {
		setDraft(next);
		grow();
		keepSoon();
	}

	const mentions = useFileMentions({
		project: projectSlug,
		token: auth.token,
		textarea: () => textarea,
		value: draft,
		onChange: accept,
	});

	/** Empty the box: `/clear`, or a command that has run. */
	function clearDraft(): void {
		setDraft("");
		if (textarea) textarea.value = "";
		grow();
		if (keepTimer) clearTimeout(keepTimer);
		keepTimer = undefined;
		if (keptFor) composerDrafts.clear(keptFor);
	}

	// Mentions and known commands, tinted behind the text as it is written.
	let followScroll: ((top: number) => void) | undefined;
	const commandNames = createMemo(
		() => new Set((props.commands ?? []).map((command) => command.name.toLowerCase())),
	);
	const highlights = createMemo(() => promptParts(draft(), commandNames()));

	const slash = useSlashCommands({
		textarea: () => textarea,
		commands: () => props.commands ?? [],
		value: draft,
		onChange: accept,
		run: (command, argument) => {
			if (command.id === "clear") {
				clearDraft();
				return true;
			}
			return props.onCommand?.(command, argument) ?? false;
		},
	});

	// The open list's ids, so the field can say which item is picked.
	const listId = createUniqueId();
	const slashId = `${listId}-commands`;
	const mentionsId = `${listId}-files`;
	const openList = (): { id: string; active: number; count: number } | null => {
		if (mentions.open())
			return { id: mentionsId, active: mentions.selectedIndex(), count: mentions.files().length };
		if (slash.open())
			return { id: slashId, active: slash.selectedIndex(), count: slash.matches().length };
		return null;
	};

	// Dictation into this box draws its recording bar here, not the app-wide bubble.
	const voiceOwner = {};
	const voiceTarget = {
		insert: (text: string) => {
			if (textarea) insertIntoField(textarea, text);
		},
		focus: () => textarea?.focus(),
		label: "Message",
		floatingMic: false,
		owner: voiceOwner,
	};
	const dictating = () => dictation.status() !== "idle" && dictation.owner() === voiceOwner;

	// The field is hidden while the bar shows; when it ends, the cursor goes back into it.
	let wasDictating = false;
	createEffect(dictating, (now) => {
		if (wasDictating && !now) requestAnimationFrame(() => textarea?.focus());
		wasDictating = now;
	});

	// Leaving with the bar open (another thread, another screen) would leave nothing to stop it.
	onSettled(() => () => {
		if (dictation.owner() === voiceOwner) dictation.cancel();
	});

	onSettled(() => {
		if (!form) return;
		return registerDictationTarget(form, voiceTarget);
	});

	// A draft it starts with (a task the thread is started from) gets its height at once.
	onSettled(() => grow());

	props.control?.({
		fill: (text) => {
			setDraft(text);
			keepSoon();
			if (textarea) {
				textarea.value = text;
				grow();
				textarea.focus();
				textarea.setSelectionRange(text.length, text.length);
			}
		},
	});

	/** Fit the field to its text, up to `MAX_LINES`; past that it scrolls. */
	function grow(): void {
		if (!textarea) return;
		const style = getComputedStyle(textarea);
		const line = Number.parseFloat(style.lineHeight) || 20;
		const padding = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
		const limit = line * MAX_LINES + (Number.isFinite(padding) ? padding : 0);
		textarea.style.height = "auto";
		const height = Math.min(textarea.scrollHeight, limit);
		textarea.style.height = `${height}px`;
		textarea.style.overflowY = textarea.scrollHeight > limit ? "auto" : "hidden";
	}

	function triggerMention(): void {
		if (!textarea) return;
		const val = draft();
		const cursor = textarea.selectionStart ?? val.length;
		const before = val.slice(0, cursor);
		const after = val.slice(cursor);
		const needsSpace = before.length > 0 && !before.endsWith(" ") && !before.endsWith("\n");
		const insertion = needsSpace ? " @" : "@";
		const next = `${before}${insertion}${after}`;
		const newCursor = cursor + insertion.length;
		textarea.value = next;
		accept(next);
		textarea.focus();
		textarea.setSelectionRange(newCursor, newCursor);
		mentions.handleInput();
	}

	function triggerCommand(): void {
		if (!textarea) return;
		const val = draft();
		if (!val.startsWith("/")) {
			const next = `/${val}`;
			textarea.value = next;
			accept(next);
			textarea.focus();
			textarea.setSelectionRange(1, 1);
		} else {
			textarea.focus();
			textarea.setSelectionRange(1, 1);
		}
		slash.handleInput();
	}

	function handleMenuSelect(id: string): void {
		if (id === "files") {
			filePicker?.click();
		} else if (id === "photo") {
			photoPicker?.click();
		} else if (id === "camera") {
			cameraPicker?.click();
		} else if (id === "project") {
			setProjectPickerOpen(true);
		} else if (id === "mention") {
			triggerMention();
		} else if (id === "commands") {
			triggerCommand();
		} else if (id === "settings") {
			setSettingsOpen(true);
			requestAnimationFrame(() => {
				if (!props.phone || !settingsPanel?.isConnected || !untrack(settingsOpen)) return;
				settingsPanel.showPopover?.();
				settingsHeading?.focus({ preventScroll: true });
			});
		} else if (id === "dictate") {
			void dictation.toggle(voiceTarget);
		} else if (id === "crew") {
			props.crew?.onToggle();
		}
	}

	const plusMenuGroups = (): MenuGroup[] => {
		const add: MenuItem[] = [];
		const workbench = !props.phone && !isTouchDevice();
		if (isTouchDevice()) {
			add.push(
				{ id: "photo", label: "Photos", icon: <ImageIcon />, tone: "accent" },
				{ id: "camera", label: "Camera", icon: <CameraIcon />, tone: "violet" },
			);
		}
		add.push(
			{
				id: "files",
				label: isTouchDevice() ? "Files" : "Upload files",
				icon: workbench ? <AttachGlyph kind="file" /> : <AttachIcon />,
				tone: "success",
				shortcut: "Mod U",
			},
			{
				id: "project",
				label: isTouchDevice() ? "Project" : "Add from project",
				icon: workbench ? <AttachGlyph kind="context" /> : <FolderIcon />,
				tone: "warning",
				disabled: !projectSlug(),
			},
		);

		return [
			{ look: "tiles", items: add },
			...(props.crew
				? [
						{
							items: [
								{
									id: "crew",
									label: props.crew.on ? "Crew is on" : "Start as a crew",
									description: "This agent leads; worker threads take the parts",
									icon: <Icon icon={UserGroupIcon} size="sm" />,
									...(props.crew.on ? { trailing: <CheckIcon /> } : {}),
								},
							],
						},
					]
				: []),
			{
				items: [
					...(props.phone && dockContent()
						? [
								{
									id: "settings",
									label: "Thread settings",
									description: "Branch, role and other thread controls",
									icon: <SettingsIcon size="sm" />,
								},
							]
						: []),
					...(props.phone && (hasMessage() || props.running)
						? [
								{
									id: "dictate",
									label: "Dictate into message",
									description: "Add spoken words to this draft",
									icon: <MicIcon size="sm" />,
								},
							]
						: []),
					{
						id: "mention",
						label: "Mention a file",
						description: "Type @ in the composer",
						icon: <EditIcon size="sm" />,
						shortcut: "@",
					},
					{
						id: "commands",
						label: "Commands",
						description: "Type / in the composer",
						icon: <TerminalIcon size="sm" />,
						shortcut: "/",
					},
				],
			},
		];
	};

	async function send(steer = false): Promise<void> {
		if (hasPendingUploads()) return;
		const sentDraft = draft();
		const text = sentDraft.trim();
		const origin = draftGeneration;
		const originKey = keptFor;
		const attached = files();
		const refs = projectFiles();

		if ((!text && !attached.length && !refs.length) || props.disabled) return;

		if (hasUploadErrors()) {
			setFileError("Resolve failed uploads before sending.");
			return;
		}

		if (text && !attached.length && !refs.length && props.onCommand) {
			const action = slash.handleSend(text);
			if (action === "handled") {
				clearDraft();
				return;
			}
			if (action === "keep") {
				textarea?.focus();
				return;
			}
		}

		if (sending()) return;
		setSending(true);

		const fullText = appendProjectReferences(text, refs);

		try {
			if (
				await (steer && props.running
					? props.onSend(
							fullText,
							attached.map((item) => item.file),
							true,
						)
					: props.onSend(
							fullText,
							attached.map((item) => item.file),
						))
			) {
				if (origin !== draftGeneration) {
					if (originKey && keptFor !== originKey && composerDrafts.read(originKey) === sentDraft)
						composerDrafts.clear(originKey);
					return;
				}
				clearDraft();
				clearFiles();
				setProjectFiles([]);
				setFileError(null);
			}
		} catch (cause) {
			if (origin !== draftGeneration) return;
			setFileError(
				cause instanceof Error ? cause.message : "Could not send attachments. Try again.",
			);
		} finally {
			if (origin === draftGeneration) setSending(false);
		}
	}

	return (
		<>
			<div
				class="relative"
				onPointerDown={(event) => {
					// The blank mobile composer must not collapse before a toolbar tap commits.
					if (
						props.phone &&
						event.target instanceof Element &&
						event.target.closest("button:is(.writing-model, .writing-add, .writing-mic)")
					)
						keepTouchFocus(event);
				}}
			>
				<PromptBox
					class={props.phoneReply ? "writing-surface grid2-phone-reply" : "writing-surface"}
					hasMessage={hasMessage()}
					compact={
						!props.running &&
						!settingsOpen() &&
						!props.disabled &&
						!draft() &&
						!files().length &&
						!projectFiles().length &&
						!sending() &&
						!fileError() &&
						!dictating()
					}
					working={props.running}
					onDragOver={(event) => {
						if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
					}}
					onDrop={(event) => {
						event.preventDefault();
						event.stopPropagation();
						addFiles(Array.from(event.dataTransfer?.files ?? []));
					}}
					attachments={
						files().length > 0 || projectFiles().length > 0 || sending() || fileError() ? (
							<>
								<For each={projectFiles()}>
									{(path) => (
										<Attachment
											name={path}
											reference
											disabled={sending()}
											onRemove={() =>
												setProjectFiles((current) => current.filter((p) => p !== path))
											}
										/>
									)}
								</For>
								<For each={files()}>
									{(item) => (
										<Attachment
											name={item.name}
											size={item.size}
											preview={item.preview}
											progress={item.status === "uploading" ? item.progress : undefined}
											error={item.status === "error" ? item.error : null}
											onRetry={() => retryFile(item)}
											onOpen={
												item.preview
													? () =>
															setPreviewTarget({
																name: item.name,
																size: item.size,
																preview: item.preview,
															})
													: undefined
											}
											disabled={sending()}
											onRemove={() => removeFile(item)}
										/>
									)}
								</For>
								<Show when={hasPendingUploads()}>
									<Row gap={1} class="text-caption text-fg-subtle">
										<SpinnerIcon class="size-3 animate-spin" />
										<span>Uploading files…</span>
									</Row>
								</Show>
								<Show when={sending()}>
									<Text size="caption">Sending…</Text>
								</Show>
								<Show when={fileError()}>
									<Text tone="danger">{fileError()}</Text>
								</Show>
							</>
						) : undefined
					}
					formRef={(el) => {
						form = el;
					}}
					voice={
						dictating() ? (
							<VoiceBar
								startedAt={dictation.startedAt() ?? Date.now()}
								levels={dictation.levels()}
								heard={dictation.interim()}
								transcribing={dictation.status() === "transcribing"}
								onCancel={() => dictation.cancel()}
								onDone={() => dictation.toggle(voiceTarget)}
							/>
						) : undefined
					}
					onSubmit={() => void send()}
					overlay={
						<>
							<Show when={mentions.open()}>
								<FileMentionPopup
									id={mentionsId}
									project={projectSlug()}
									files={mentions.files()}
									loading={mentions.loading()}
									selectedIndex={mentions.selectedIndex()}
									onSelect={mentions.selectFile}
									onClose={mentions.close}
								/>
							</Show>
							<Show when={slash.open()}>
								<SlashMenu
									id={slashId}
									commands={slash.matches()}
									selectedIndex={slash.selectedIndex()}
									onSelect={slash.selectCommand}
								/>
							</Show>
						</>
					}
					field={
						<div class="prompt-field relative">
							<PromptHighlights
								parts={highlights()}
								scroller={(follow) => {
									followScroll = follow;
								}}
							/>
							<textarea
								ref={(el) => {
									textarea = el;
								}}
								onScroll={(event) => followScroll?.(event.currentTarget.scrollTop)}
								onPointerDown={(event) =>
									event.currentTarget.toggleAttribute("data-tapped", event.pointerType !== "mouse")
								}
								onFocus={() => {
									// The idle pill uses a different line box. Measure after its writing layout applies.
									requestAnimationFrame(grow);
								}}
								onBlur={(event) => event.currentTarget.removeAttribute("data-tapped")}
								rows={props.roomy && !props.phone ? 2 : 1}
								value={draft()}
								placeholder={props.placeholder ?? PLACEHOLDER}
								aria-label="Message"
								aria-controls={openList()?.id}
								aria-activedescendant={(() => {
									const list = openList();
									return list && list.count > 0 ? `${list.id}-${list.active}` : undefined;
								})()}
								enterkeyhint={hasSendKey() ? "send" : "enter"}
								disabled={props.disabled || sending()}
								onInput={(event) => {
									setDraft(event.currentTarget.value);
									grow();
									keepSoon();
									mentions.handleInput();
									slash.handleInput();
								}}
								onKeyUp={() => {
									mentions.handleInput();
									slash.handleInput();
								}}
								onClick={() => {
									mentions.handleInput();
									slash.handleInput();
								}}
								onPaste={(event) => {
									const pastedFiles = Array.from(event.clipboardData?.files ?? []);
									if (pastedFiles.length) {
										event.preventDefault();
										addFiles(pastedFiles);
									}
								}}
								onKeyDown={(event) => {
									if (mentions.handleKeyDown(event)) return;
									if (slash.handleKeyDown(event)) return;
									if (
										(event.metaKey || event.ctrlKey) &&
										!event.shiftKey &&
										!event.altKey &&
										event.key.toLowerCase() === "u"
									) {
										event.preventDefault();
										filePicker?.click();
										return;
									}
									if (
										event.key === "Enter" &&
										!event.shiftKey &&
										!event.isComposing &&
										hasSendKey()
									) {
										event.preventDefault();
										// While the agent works, ⌘/Ctrl+Enter steers; Enter queues.
										void send(event.metaKey || event.ctrlKey);
									}
								}}
								class={PROMPT_FIELD}
							/>
						</div>
					}
					tools={
						<>
							<input
								ref={(el) => {
									filePicker = el;
								}}
								type="file"
								multiple
								hidden
								aria-label="Choose attachments"
								onChange={(event) => {
									addFiles(Array.from(event.currentTarget.files ?? []));
									event.currentTarget.value = "";
								}}
							/>
							<input
								ref={(el) => {
									cameraPicker = el;
								}}
								type="file"
								accept="image/*"
								capture="environment"
								hidden
								aria-label="Take a photo"
								onChange={(event) => {
									addFiles(Array.from(event.currentTarget.files ?? []));
									event.currentTarget.value = "";
								}}
							/>
							<input
								ref={(el) => {
									photoPicker = el;
								}}
								type="file"
								accept="image/*"
								multiple
								hidden
								aria-label="Choose photos"
								onChange={(event) => {
									addFiles(Array.from(event.currentTarget.files ?? []));
									event.currentTarget.value = "";
								}}
							/>
							<Menu
								label="Add or attach"
								title="Add to message"
								width={props.phone ? "md:w-64" : "grid2-attach-menu-width"}
								placement="top-start"
								control={(control) => {
									addMenu = control;
								}}
								triggerClass={`writing-add ${PROMPT_ADD}`}
								trigger={
									props.desktopReply ? (
										<ThreadGlyph name="reply-add" />
									) : props.phoneReply ? (
										<ThreadGlyph name="phone-plus" />
									) : (
										<PlusIcon class="size-4" />
									)
								}
								groups={plusMenuGroups()}
								onSelect={handleMenuSelect}
							/>
						</>
					}
					options={
						<>
							<div class="prompt-controls contents">{props.controls}</div>
							<MicButton
								target={() => (textarea ? voiceTarget : null)}
								icon={
									props.desktopReply ? (
										<ThreadGlyph name="reply-mic" />
									) : props.phoneReply ? (
										<ThreadGlyph name="phone-mic" />
									) : undefined
								}
								class={`writing-mic ${MIC_BUTTON}`}
							/>
						</>
					}
					send={
						<Show
							when={props.running}
							fallback={
								<button
									onPointerDown={keepTouchFocus}
									type="submit"
									aria-label={hasPendingUploads() ? "Uploading attachments…" : "Send"}
									title={hasPendingUploads() ? "Waiting for uploads to finish…" : undefined}
									disabled={
										(!draft().trim() && !files().length && !projectFiles().length) ||
										props.disabled ||
										sending() ||
										hasPendingUploads() ||
										hasUploadErrors()
									}
									class={`writing-send ${SEND_BUTTON}`}
								>
									<Show
										when={hasPendingUploads()}
										fallback={props.desktopReply ? <ThreadGlyph name="reply-send" /> : <SendIcon />}
									>
										<SpinnerIcon class="size-4 animate-spin" />
									</Show>
								</button>
							}
						>
							<Show when={draft().trim() || files().length || projectFiles().length}>
								<button
									onPointerDown={keepTouchFocus}
									type="button"
									aria-label={
										props.steerRestarts
											? "Steer: stop this turn and send this now"
											: "Steer: send into this turn now"
									}
									title={
										props.steerRestarts
											? "Steer: this agent cannot take a message mid-turn, so its turn stops and it carries on with this (⌘/Ctrl+Enter)"
											: "Steer: send into this turn now (⌘/Ctrl+Enter)"
									}
									disabled={props.disabled || sending() || hasPendingUploads() || hasUploadErrors()}
									onClick={() => void send(true)}
									class={`writing-steer ${STEER_BUTTON}`}
								>
									Steer
								</button>
								<button
									onPointerDown={keepTouchFocus}
									type="submit"
									aria-label="Queue: send when this turn ends"
									title="Queue: send when this turn ends (Enter)"
									disabled={props.disabled || sending() || hasPendingUploads() || hasUploadErrors()}
									class={`writing-send ${SEND_BUTTON}`}
								>
									<SendIcon />
								</button>
							</Show>
							<button
								onPointerDown={keepTouchFocus}
								type="button"
								aria-label="Stop"
								onClick={() => props.onStop?.()}
								class={`writing-stop ${STOP_BUTTON}`}
							>
								<WorkingRing />
								<StopSquareIcon />
							</button>
						</Show>
					}
					banners={props.banners}
					dock={
						<Show when={dockContent()}>
							{(content) => (
								<section
									class="writing-settings min-w-0"
									ref={(el) => {
										settingsPanel = el;
									}}
									popover={props.phone ? "auto" : undefined}
									onToggle={(event) => {
										if (!props.phone || event.currentTarget.matches(":popover-open")) return;
										setSettingsOpen(false);
										form
											?.querySelector<HTMLButtonElement>(".writing-add")
											?.focus({ preventScroll: true });
									}}
									data-open={settingsOpen() ? "" : undefined}
									aria-label="Thread settings"
								>
									<div class="writing-settings-heading lg:hidden">
										<h2
											id={settingsId}
											tabindex="-1"
											ref={(el) => {
												settingsHeading = el;
											}}
										>
											Thread settings
										</h2>
										<button
											type="button"
											class="focus-ring writing-close"
											aria-label="Close thread settings"
											onClick={dismissSettings}
										>
											<CloseIcon size="md" />
										</button>
									</div>
									{content()}
								</section>
							)}
						</Show>
					}
				/>
				<Show when={isDraggingOver()}>
					<div class="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-surface/90 ring-2 ring-accent">
						<Row gap={2} class="font-medium text-accent">
							<UploadIcon class="size-5" />
							<span>Drop files to attach</span>
						</Row>
					</div>
				</Show>
			</div>

			<Show when={previewTarget()}>
				{(target) => (
					<AttachmentPreviewDialog
						open={true}
						name={target().name}
						size={target().size}
						preview={target().preview}
						onClose={() => setPreviewTarget(null)}
					/>
				)}
			</Show>

			<Show when={projectPickerOpen()}>
				<AttachmentProjectPicker
					open={true}
					project={projectSlug()}
					token={auth.token}
					onClose={() => setProjectPickerOpen(false)}
					onSelect={(path) =>
						setProjectFiles((current) => (current.includes(path) ? current : [...current, path]))
					}
				/>
			</Show>
		</>
	);
}
