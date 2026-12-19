import type { JSX } from "@solidjs/web";

// Exact vector exports from the owner's desktop design, not raster screen captures.
const files = import.meta.glob<string>("../assets/grid2/*.svg", {
	query: "?url&no-inline",
	import: "default",
	eager: true,
});
export type Grid2GlyphName =
	| "agent"
	| "blueprints"
	| "compose"
	| "created"
	| "desk-home"
	| "disclosure"
	| "document"
	| "help"
	| "home"
	| "inbox"
	| "issue-stack"
	| "issues"
	| "layers"
	| "lead"
	| "members"
	| "more"
	| "notes"
	| "priority"
	| "project-home"
	| "project-level"
	| "project-mark"
	| "project-title"
	| "projects"
	| "reviews"
	| "search"
	| "share-link"
	| "target"
	| "team"
	| "threads"
	| "workbench"
	| "write-update";

export function Grid2Glyph(props: { name: Grid2GlyphName; class?: string }): JSX.Element {
	return (
		<img
			class={["grid2-glyph", props.class]}
			src={files[`../assets/grid2/${props.name}.svg`]}
			alt=""
			aria-hidden="true"
		/>
	);
}
