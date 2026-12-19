import type { JSX } from "@solidjs/web";

import context from "../assets/grid2/context.svg";
import disclosure from "../assets/grid2/disclosure.svg";
import profile from "../assets/grid2/profile.svg";
import project from "../assets/grid2/project.svg";
import replyAdd from "../assets/grid2/reply-add.svg";
import replyMic from "../assets/grid2/reply-mic.svg";
import replySend from "../assets/grid2/reply-send.svg";

const GLYPHS = {
	context: { src: context, palette: "dark" },
	disclosure: { src: disclosure, palette: "dark" },
	profile: { src: profile, palette: "light" },
	project: { src: project, palette: "dark" },
	"reply-add": { src: replyAdd, palette: "dark" },
	"reply-mic": { src: replyMic, palette: "dark" },
	"reply-send": { src: replySend, palette: "dark" },
} as const;

export function ThreadGlyph(props: { name: keyof typeof GLYPHS }): JSX.Element {
	const glyph = () => GLYPHS[props.name];
	return (
		<img
			alt=""
			aria-hidden="true"
			class="grid2-thread-glyph"
			data-reference-palette={glyph().palette}
			src={glyph().src}
		/>
	);
}
