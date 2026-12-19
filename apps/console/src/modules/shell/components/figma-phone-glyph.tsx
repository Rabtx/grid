import type { JSX } from "@solidjs/web";

const glyphs = import.meta.glob<string>("../assets/figma-phone/*.svg", {
	eager: true,
	// Hashed SVGs are cached by the PWA when encountered, not embedded in its entry JS.
	query: "?url&no-inline",
	import: "default",
});

/** Figma's visible source glyph. Keep the original SVG's intrinsic geometry. */
export function FigmaPhoneGlyph(props: { name: string; signal?: boolean }): JSX.Element {
	return (
		<span class="grid-figma-glyph" data-signal={props.signal ? "" : undefined} aria-hidden="true">
			<img src={glyphs[`../assets/figma-phone/${props.name}.svg`]} alt="" draggable={false} />
		</span>
	);
}
