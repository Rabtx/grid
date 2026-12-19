import type { JSX } from "@solidjs/web";
import { createSignal, onSettled, Show } from "solid-js";

import { FLOATING_MIC, MicIcon, VoiceDock, VoiceError, VoiceStatus } from "@/kit";
import { registerCommand } from "@/lib/keybindings";
import { useAuth } from "@/modules/auth";

import { dictation, configureTranscription } from "../lib/dictation";
import { type DictationTarget, lastTarget, trackFocus } from "../lib/dictation-target";
import { transcribeWithRunner } from "../services/transcribe.service";

/**
 * The app-wide voice input, mounted once. A mic floats above the keyboard whenever the cursor is
 * in a text field; tap it, speak, tap again, and the words land at the cursor. While listening,
 * a bubble shows what has been heard so far. Ctrl+Shift+Space (⌘⇧Space on macOS) toggles it from
 * a physical keyboard. Surfaces with their own mic key (the terminal) use `dictation` directly.
 */
export function VoiceControls(): JSX.Element {
	const auth = useAuth();
	const [focused, setFocused] = createSignal<DictationTarget | null>(null);
	// Clear of the status bar that closes every signed-in screen.
	const CLEARANCE = 48;
	const [bottom, setBottom] = createSignal(CLEARANCE);

	configureTranscription(async (audio) => {
		const token = auth.token() ?? (await auth.renew());
		if (!token) throw new Error("Sign in again to use voice input.");
		return transcribeWithRunner(token, audio);
	});

	const active = () => dictation.status() !== "idle";
	// A target that draws dictation itself (the composer's recording bar) needs neither.
	const drawnHere = () => active() && dictation.owner() === null;
	const showMic = () => drawnHere() || (!active() && focused()?.floatingMic === true);

	onSettled(() => {
		const stopTracking = trackFocus(setFocused);

		// Sit just above the on-screen keyboard: it shrinks the visual viewport, not the layout one.
		const place = () => {
			const viewport = window.visualViewport;
			const hidden = viewport ? window.innerHeight - (viewport.offsetTop + viewport.height) : 0;
			setBottom(Math.max(0, hidden) + CLEARANCE);
		};
		place();
		window.visualViewport?.addEventListener("resize", place);
		window.visualViewport?.addEventListener("scroll", place);

		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape" && active()) dictation.cancel();
		};
		// Capture, so it works while the terminal (which eats keys) has focus.
		document.addEventListener("keydown", onKey, { capture: true });
		const stopCommand = registerCommand("voice.toggle", () => dictation.toggle(lastTarget()));

		return () => {
			stopTracking();
			window.visualViewport?.removeEventListener("resize", place);
			window.visualViewport?.removeEventListener("scroll", place);
			document.removeEventListener("keydown", onKey, { capture: true });
			stopCommand();
		};
	});

	return (
		<VoiceDock bottom={bottom()}>
			<Show when={drawnHere()}>
				<VoiceStatus
					label={
						dictation.status() === "transcribing"
							? "Transcribing…"
							: `Listening · into ${dictation.targetLabel() ?? "the cursor"}`
					}
					heard={dictation.interim()}
				/>
			</Show>
			<Show when={dictation.error()}>
				{(message) => <VoiceError message={message()} onDismiss={() => dictation.dismissError()} />}
			</Show>
			<Show when={showMic()}>
				<MicButton />
			</Show>
		</VoiceDock>
	);
}

/**
 * The mic itself: never takes focus, so the cursor (and the phone keyboard) stay where they were.
 * Also used by surfaces that host their own mic, like the terminal key bar.
 */
export function MicButton(props: {
	class?: string;
	target?: () => DictationTarget | null;
	icon?: JSX.Element;
}): JSX.Element {
	const listening = () => dictation.status() === "listening";
	const busy = () => dictation.status() === "transcribing";
	return (
		<button
			type="button"
			aria-label={listening() ? "Stop voice input" : "Voice input"}
			aria-pressed={listening() ? "true" : "false"}
			disabled={busy()}
			onPointerDown={(event) => event.preventDefault()}
			onClick={() => dictation.toggle(props.target ? props.target() : lastTarget())}
			class={props.class ?? FLOATING_MIC}
		>
			{(!listening() && props.icon) || (
				<MicIcon size="md" class={listening() ? "motion-safe:animate-pulse" : ""} />
			)}
		</button>
	);
}
