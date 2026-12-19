import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, onSettled, Show, untrack } from "solid-js";

import { CloseIcon } from "./icons";
import { SHEET_CLOSE } from "./popover";
import "./mobile-sheet.css";

import { attachSwipe } from "./sheet-gestures";

type Kind = "dialog" | "drawer" | "sidebar";

// dialog: a bottom sheet on phones; from md a centred card.
// drawer: full screen on phones; from md a panel on the right, as tall as the window.
// sidebar: navigation from the left edge, for phones; it shows the background image, if any.
const PLACEMENT: Record<Kind, string> = {
	sidebar:
		"backdrop-drawer rule-fade-r !shadow-none m-0 mr-auto h-dvh max-h-dvh w-full max-w-none sm:max-w-96 -translate-x-full bg-surface-raised pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] open:translate-x-0 starting:open:-translate-x-full",
	dialog:
		"mx-0 mt-auto mb-0 max-h-[92dvh] w-full max-w-none translate-y-full rounded-t-kit-2xl pb-[env(safe-area-inset-bottom)] open:translate-y-0 starting:open:translate-y-full md:m-auto md:max-h-[85dvh] md:w-[min(var(--dialog-width,30rem),calc(100vw-2rem))] md:translate-y-0 md:rounded-kit-xl md:pb-0 md:opacity-0 md:open:opacity-100 md:starting:open:translate-y-2 md:starting:open:opacity-0",
	drawer:
		"m-0 h-dvh max-h-dvh w-full max-w-none translate-y-full pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] open:translate-y-0 starting:open:translate-y-full md:my-2 md:mr-2 md:ml-auto md:h-[calc(100dvh-1rem)] md:max-h-[calc(100dvh-1rem)] md:w-[min(var(--dialog-width,42rem),calc(100vw-1rem))] md:translate-x-[calc(100%+1rem)] md:translate-y-0 md:rounded-kit-xl md:pt-0 md:pb-0 md:open:translate-x-0 md:starting:open:translate-x-[calc(100%+1rem)] md:starting:open:translate-y-0",
};

/**
 * A modal on the native `<dialog>`: focus is trapped, the page is inert and Escape closes it.
 * Tapping the backdrop or swiping the phone sheet down closes it too. The caller owns `open`.
 */
export function Dialog(props: {
	open: boolean;
	onClose: () => void;
	title: string;
	description?: string;
	kind?: Kind;
	/** In-flow non-modal inspector from 80rem. Other dialogs remain native modals. */
	dockOnWide?: boolean;
	/** Width from md, e.g. `36rem`. */
	width?: string;
	/** Buttons along the bottom, right-aligned on desktop and stacked on phones. */
	footer?: JSX.Element;
	/** Hide the title bar; the content draws its own. */
	bare?: boolean;
	/** What Enter in one of its fields does, as the primary button would (a form's submit). */
	onSubmit?: () => void;
	children: JSX.Element;
}): JSX.Element {
	let dialog: HTMLDialogElement | undefined;
	const kind = () => props.kind ?? "dialog";

	const media =
		untrack(() => props.dockOnWide) && typeof matchMedia === "function"
			? matchMedia("(min-width: 80rem)")
			: undefined;
	const [docked, setDocked] = createSignal(Boolean(media?.matches));
	let openedDocked = false;

	onSettled(() => {
		if (!media) return;
		const resize = () => setDocked(media.matches);
		// Another native modal or a popover always has first claim on Escape.
		const escape = (event: KeyboardEvent) => {
			if (
				event.defaultPrevented ||
				event.isComposing ||
				event.key !== "Escape" ||
				!docked() ||
				!dialog?.open ||
				document.querySelector(":modal, :popover-open")
			)
				return;
			event.preventDefault();
			props.onClose();
		};
		media.addEventListener?.("change", resize);
		document.addEventListener("keydown", escape);
		return () => {
			media.removeEventListener?.("change", resize);
			document.removeEventListener("keydown", escape);
		};
	});

	createEffect(
		() => [props.open, docked()] as const,
		([open, dock]) => {
			if (!dialog) return;
			const switching = open && dialog.open && openedDocked !== dock;
			const field =
				switching && dialog.contains(document.activeElement)
					? (document.activeElement as HTMLElement | null)
					: null;
			// Reuse one DOM and draft. A native dialog must first close to change modality.
			if (switching) dialog.close();
			if (open && !dialog.open) {
				if (dock) dialog.show();
				else dialog.showModal();
				openedDocked = dock;
				field?.focus({ preventScroll: true });
			} else if (!open && dialog.open) dialog.close();
		},
	);

	return (
		// oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- backdrop light-dismiss; Escape already closes the modal dialog
		<dialog
			ref={(el) => {
				dialog = el;
				attachSwipe(
					el,
					() =>
						kind() === "sidebar"
							? "left"
							: kind() === "drawer" && matchMedia("(min-width: 48rem)").matches
								? null
								: "down",
					() => props.onClose(),
				);
			}}
			aria-label={props.title}
			data-grid-sheet={kind()}
			data-desktop-inspector={props.dockOnWide ? "" : undefined}
			aria-modal={props.dockOnWide && props.open ? (docked() ? "false" : "true") : undefined}
			onClose={() =>
				untrack(() => {
					// A close event from a resize can arrive after the same dialog reopened.
					if (!props.dockOnWide || (!dialog?.open && props.open)) props.onClose();
				})
			}
			onClick={(event) => {
				if (!docked() && event.target === event.currentTarget) props.onClose();
			}}
			style={props.width ? { "--dialog-width": props.width } : undefined}
			class={`flex-col overflow-hidden bg-surface-raised p-0 text-fg shadow-float transition-[translate,opacity,display,overlay] transition-discrete duration-slow ease-sheet backdrop:bg-black/30 open:flex ${PLACEMENT[kind()]}`}
		>
			<Show when={kind() !== "sidebar"}>
				<div
					aria-hidden="true"
					class="grid-sheet-grip pointer-events-none mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-fill-strong md:hidden"
				/>
			</Show>
			<Show when={!props.bare}>
				<header class="grid-sheet-head flex shrink-0 items-start gap-3 px-5 pt-4 pb-3 md:pt-5">
					<div class="min-w-0 flex-1">
						<h2 class="font-medium text-fg text-heading">{props.title}</h2>
						<Show when={props.description}>
							<p class="mt-0.5 text-body text-fg-subtle">{props.description}</p>
						</Show>
					</div>
					<button
						type="button"
						aria-label="Close"
						onClick={() => props.onClose()}
						class={`${SHEET_CLOSE} -mt-1 -mr-1`}
					>
						<CloseIcon />
					</button>
				</header>
			</Show>
			{/* oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- Enter in a field submits, as in a form */}
			<div
				class={`grid-sheet-body min-h-0 flex-1 overflow-y-auto ${props.bare ? "" : "px-5 pb-5"}`}
				onKeyDown={(event) => {
					const field = event.target as HTMLElement;
					if (
						!props.onSubmit ||
						event.key !== "Enter" ||
						event.isComposing ||
						event.shiftKey ||
						field.tagName !== "INPUT"
					)
						return;
					event.preventDefault();
					props.onSubmit();
				}}
			>
				{props.children}
			</div>
			<Show when={props.footer}>
				<footer class="grid-sheet-foot flex shrink-0 flex-col-reverse gap-2 border-line border-t px-5 py-3 md:flex-row md:justify-end">
					{props.footer}
				</footer>
			</Show>
		</dialog>
	);
}

/**
 * The bar across the top of a bare drawer: what is open (a key, when it changed) on the left,
 * its actions and the close button on the right.
 */
export function PanelBar(props: { children: JSX.Element; actions?: JSX.Element }): JSX.Element {
	return (
		<header class="flex min-h-12 shrink-0 items-center gap-2 border-line border-b px-3">
			<div class="flex min-w-0 flex-1 items-center gap-2">{props.children}</div>
			<Show when={props.actions}>
				<div class="flex shrink-0 items-center gap-1">{props.actions}</div>
			</Show>
		</header>
	);
}

/**
 * A form along the bottom of a panel (the task drawer's message box), clear of the phone's home
 * indicator.
 */
export function PanelFooter(props: { onSubmit: () => void; children: JSX.Element }): JSX.Element {
	return (
		<form
			class="flex shrink-0 items-center gap-2 border-line border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
			onSubmit={(event) => {
				event.preventDefault();
				props.onSubmit();
			}}
		>
			{props.children}
		</form>
	);
}

/** Are you sure: what will happen, and a button that says so. Danger in red when it cannot be undone. */
export function ConfirmDialog(props: {
	open: boolean;
	onClose: () => void;
	onConfirm: () => void;
	title: string;
	description: string;
	confirm: string;
	danger?: boolean;
	/** The action is running: the button waits and cannot be pressed twice. */
	pending?: boolean;
	/** Keep the dialog open after confirming (the caller closes it when the work is done). */
	stayOpen?: boolean;
}): JSX.Element {
	return (
		<Dialog
			open={props.open}
			onClose={props.onClose}
			title={props.title}
			width="26rem"
			footer={
				<>
					<button
						type="button"
						onClick={() => props.onClose()}
						class="focus-ring h-kit-control rounded-pill px-3.5 font-medium text-body text-fg-muted hover:bg-fill hover:text-fg"
					>
						Cancel
					</button>
					<button
						type="button"
						disabled={props.pending}
						onClick={() => {
							props.onConfirm();
							if (!props.stayOpen) props.onClose();
						}}
						class={`focus-ring h-kit-control rounded-pill px-3.5 font-medium text-body disabled:opacity-50 ${props.danger ? "bg-danger text-white hover:bg-danger/90" : "bg-inverse text-inverse-fg hover:bg-inverse/88"}`}
					>
						{props.pending ? "Working…" : props.confirm}
					</button>
				</>
			}
		>
			<p class="text-body text-fg-muted">{props.description}</p>
		</Dialog>
	);
}
