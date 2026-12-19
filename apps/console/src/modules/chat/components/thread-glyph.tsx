import type { JSX } from "@solidjs/web";

import context from "../assets/grid2/context.svg";
import disclosure from "../assets/grid2/disclosure.svg";
import profile from "../assets/grid2/profile.svg";
import project from "../assets/grid2/project.svg";
import replyAdd from "../assets/grid2/reply-add.svg";
import replyMic from "../assets/grid2/reply-mic.svg";
import replySend from "../assets/grid2/reply-send.svg";

import phoneWaiting from "../assets/grid2-phone/waiting.svg";
import phoneBack from "../assets/grid2-phone/back.svg";
import phoneBackCapture from "../assets/grid2-phone/back-capture.svg";
import phoneMore from "../assets/grid2-phone/more.svg";
import phoneMoreCapture from "../assets/grid2-phone/more-capture.svg";
import phonePlus from "../assets/grid2-phone/plus.svg";
import phoneMic from "../assets/grid2-phone/mic.svg";
import attachFile from "../assets/grid2-phone/attach-file.svg";
import attachFileCapture from "../assets/grid2-phone/attach-file-capture.svg";
import attachContextCapture from "../assets/grid2-phone/attach-context-capture.svg";
import attachContext from "../assets/grid2-phone/attach-context.svg";

const GLYPHS = {
	"phone-waiting": { src: phoneWaiting, palette: "fixed" },
	"phone-back": { src: phoneBack, palette: "dark" },
	"phone-back-capture": { src: phoneBackCapture, palette: "dark" },
	"phone-more": { src: phoneMore, palette: "dark" },
	"phone-more-capture": { src: phoneMoreCapture, palette: "dark" },
	"phone-plus": { src: phonePlus, palette: "dark" },
	"phone-mic": { src: phoneMic, palette: "dark" },
	"attach-file": { src: attachFile, palette: "light" },
	"attach-context": { src: attachContext, palette: "light" },
	"attach-file-capture": { src: attachFileCapture, palette: "light" },
	"attach-context-capture": { src: attachContextCapture, palette: "light" },
	context: { src: context, palette: "dark" },
	disclosure: { src: disclosure, palette: "dark" },
	profile: { src: profile, palette: "light" },
	project: { src: project, palette: "dark" },
	"reply-add": { src: replyAdd, palette: "dark" },
	"reply-mic": { src: replyMic, palette: "dark" },
	"reply-send": { src: replySend, palette: "dark" },
} as const;

export function ThreadGlyph(props: { name: keyof typeof GLYPHS; class?: string }): JSX.Element {
	const glyph = () => GLYPHS[props.name];
	return (
		<img
			alt=""
			aria-hidden="true"
			class={["grid2-thread-glyph", props.class]}
			data-reference-palette={glyph().palette}
			src={glyph().src}
		/>
	);
}

export function AttachGlyph(props: { kind: "file" | "context" }): JSX.Element {
	return (
		<span class="grid2-attach-menu-layers" aria-hidden="true">
			<ThreadGlyph
				name={props.kind === "file" ? "attach-file" : "attach-context"}
				class="grid2-attach-menu-glyph"
			/>
			<ThreadGlyph
				name={props.kind === "file" ? "attach-file-capture" : "attach-context-capture"}
				class="grid2-attach-menu-capture"
			/>
		</span>
	);
}
