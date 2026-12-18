import type { JSX } from "@solidjs/web";
import { onSettled, Show } from "solid-js";

import "./phone-entry.css";

import { BrandLogo, BrandMark } from "./brand";

/**
 * The signed-in app: the sidebar on the sunken frame and the screen flush beside it under its
 * header, sized to the visible viewport so everything stays above a phone keyboard. The page
 * itself never scrolls; screens scroll inside `main`.
 */
export function AppFrame(props: {
	/** The desktop icon rail (the Figma Grid/Sidebar/Rail); phones have a dock and a drawer. */
	rail?: JSX.Element;
	/** Single named desktop workspace beside the active work; never applies to a phone. */
	workbench?: boolean;
	/** The desktop panel beside the rail; folded away when the person hides it. */
	sidebar?: JSX.Element;
	header: JSX.Element;
	/** Navigation lives outside the scrolling page and never overlaps the composer. */
	footer?: JSX.Element;
	/** Screens that fill the frame and scroll inside themselves (a chat, a terminal). */
	bleed?: boolean;
	/** Dialogs, drawers and palettes that belong to the app. */
	overlays?: JSX.Element;
	/**
	 * Desktop: the sidebar floats as a card over one canvas under a borderless top bar (the Figma
	 * Floating sidebar) instead of a rail and panel down the side.
	 */
	floating?: boolean;
	/** With `floating`: what sits in the canvas's lower corners (settings, the machine). */
	corners?: JSX.Element;
	children: JSX.Element;
}): JSX.Element {
	onSettled(() => {
		const html = document.documentElement;
		const viewport = window.visualViewport;
		const heightOf = () => viewport?.height ?? window.innerHeight;
		let resting = heightOf();
		let orientation = window.screen.orientation?.angle ?? 0;
		let keyboardOpen = false;
		let mounted = true;
		const fit = () => {
			if (!mounted) return;
			const height = heightOf();
			html.style.setProperty("--app-height", `${height}px`);
			// A focused tool button, an attached hardware keyboard, or tapping Back on Android
			// while a field stays focused must not remove navigation. Some browsers resize the
			// layout viewport and others only the visual viewport, so compare with the resting
			// height before the field was focused. Ignore small address/tab bar movements.
			const field = document.activeElement;
			const typing =
				field instanceof HTMLElement &&
				field.closest("main") &&
				field.matches(
					'textarea:not([readonly]), input:not([readonly]):is(:not([type]), [type="text"], [type="search"], [type="email"], [type="url"], [type="tel"], [type="number"], [type="password"]), [contenteditable="true"]',
				);
			const angle = window.screen.orientation?.angle ?? 0;
			if (angle !== orientation) {
				orientation = angle;
				resting = height;
				keyboardOpen = false;
			}
			// Focus can move to Send, a picker or the app background before the software
			// keyboard has actually retreated. Keep the layout still through that tap.
			if (typing || keyboardOpen) resting = Math.max(resting, height, window.innerHeight);
			keyboardOpen = Boolean(
				(typing || keyboardOpen) &&
				(!viewport || viewport.scale <= 1.01) &&
				resting - height >= 100,
			);
			if (!typing && !keyboardOpen) resting = height;
			html.toggleAttribute("data-phone-keyboard", keyboardOpen);
		};
		// Focusout can fire before document.activeElement points at the next control.
		const focusChanged = () => queueMicrotask(fit);
		document.addEventListener("focusin", focusChanged);
		document.addEventListener("focusout", focusChanged);
		fit();
		const previous = html.style.overflow;
		html.style.overflow = "hidden";
		window.visualViewport?.addEventListener("resize", fit);
		window.addEventListener("resize", fit);
		return () => {
			mounted = false;
			document.removeEventListener("focusin", focusChanged);
			document.removeEventListener("focusout", focusChanged);
			html.style.overflow = previous;
			html.removeAttribute("data-phone-keyboard");
			html.style.removeProperty("--app-height");
			window.visualViewport?.removeEventListener("resize", fit);
			window.removeEventListener("resize", fit);
		};
	});

	const main = (
		<main
			class={
				props.bleed
					? "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
					: "min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-gutter pt-3 pb-4 md:pt-5"
			}
		>
			{props.children}
		</main>
	);

	return (
		<Show
			when={!props.floating}
			fallback={
				<div class="backdrop-app flex h-[var(--app-height,100dvh)] flex-col overflow-hidden bg-surface text-fg">
					{props.header}
					<div class="relative flex min-h-0 flex-1">
						{/* 16px around a 232px card; its foot is kept clear for the corner controls. */}
						<Show when={props.sidebar}>
							<div class="backdrop-sidebar hidden w-66 shrink-0 min-h-0 flex-col px-4 pt-2 pb-14 lg:flex">
								{props.sidebar}
							</div>
						</Show>
						{main}
						{props.corners}
					</div>
					{props.overlays}
				</div>
			}
		>
			<div
				data-desktop-workbench={props.workbench ? "" : undefined}
				class="backdrop-app flex h-[var(--app-height,100dvh)] overflow-hidden bg-surface text-fg"
			>
				{/* Rail and panel are one surface (a breath of ink over the app), with no line between. */}
				<Show when={props.rail || props.sidebar}>
					<div
						data-desk-sidebar
						class="backdrop-sidebar rule-fade-r hidden shrink-0 bg-fill lg:flex"
					>
						<Show when={props.rail}>
							<div class="w-12 shrink-0 rail-labels:w-17">{props.rail}</div>
						</Show>
						<Show when={props.sidebar}>
							<aside data-desk-column class="w-55 shrink-0">
								{props.sidebar}
							</aside>
						</Show>
					</div>
				</Show>
				<div data-desk-work class="flex min-w-0 flex-1 flex-col">
					{props.header}
					{main}
					{props.footer}
				</div>
				{props.overlays}
			</div>
		</Show>
	);
}

/** A control pinned to a lower corner of the floating canvas. */
export function CanvasCorner(props: { side: "start" | "end"; children: JSX.Element }): JSX.Element {
	return (
		<div
			class={`absolute bottom-4 z-10 hidden items-center lg:flex ${props.side === "start" ? "left-4" : "right-4"}`}
		>
			{props.children}
		</div>
	);
}

/**
 * Signing in, setup and invites (the Figma 01 · Auth frames): the canvas, the page's card in the
 * middle on desktop and as a sheet from the bottom on phones, and where this Grid lives at the foot.
 */
export function AuthFrame(props: { children: JSX.Element }): JSX.Element {
	return (
		<div class="phone-entry desk-entry flex min-h-dvh flex-col bg-surface-sunken pt-safe text-fg">
			<header class="desk-entry-bar mx-auto flex min-h-16 w-full max-w-xl items-center justify-between gap-4 px-5 py-3">
				<BrandLogo />
				<span
					class="phone-plate phone-pill min-w-0 max-w-60 truncate px-3 py-1.5 text-caption text-fg-muted"
					title={window.location.host}
				>
					<span class="sr-only">Grid server: </span>
					{window.location.host}
				</span>
			</header>
			<main class="mx-auto flex w-full min-w-0 max-w-xl flex-1 flex-col justify-end pt-4 md:max-w-none md:items-center md:justify-center md:p-6">
				{props.children}
			</main>
		</div>
	);
}

/** The auth page's card (Figma Card / Sheet): 400px, 32px in, the card depth; a sheet on phones. */
export function AuthCard(props: { children: JSX.Element; wide?: boolean }): JSX.Element {
	return (
		<div
			class={`surface-auth flex w-full min-w-0 flex-col gap-6 px-5 pt-7 pb-[max(2rem,env(safe-area-inset-bottom))] md:p-8 ${props.wide ? "md:max-w-lg" : "md:max-w-100"}`}
		>
			{props.children}
		</div>
	);
}

/**
 * The auth card's head: a 24px title and the line under it, with the mark above on sign-in.
 * Centred on desktop, from the left on the phone sheet, as the Figma frames set them.
 */
export function AuthHead(props: {
	title: string;
	mark?: boolean;
	children: JSX.Element;
}): JSX.Element {
	return (
		<div class="entry-form-heading flex flex-col items-start gap-6 md:items-center md:text-center">
			<Show when={props.mark}>
				<BrandMark class="hidden size-10 md:block" />
			</Show>
			<div class="flex flex-col gap-2">
				<h1 class="break-words font-medium text-fg text-headline">{props.title}</h1>
				<p class="text-body-lg text-fg-muted">{props.children}</p>
			</div>
		</div>
	);
}
