/** Keep the existing project composer URL separate from the new Threads index. */
export function phoneThreadsPath(slug: string | null): string {
	return slug ? `/chat/${encodeURIComponent(slug)}?view=threads` : "/chat?view=threads";
}

export function phoneNewThreadPath(slug: string | null, focus?: "composer" | "attach"): string {
	return (
		(slug ? `/chat/${encodeURIComponent(slug)}/new` : "/chat") + (focus ? `?focus=${focus}` : "")
	);
}

export function phoneProjectToolPath(
	tool: "board" | "notes" | "blueprints",
	slug: string | null,
): string {
	if (tool === "blueprints")
		return slug ? `/home/blueprints/${encodeURIComponent(slug)}/graph` : "/home/projects";
	return slug ? `/${tool}/${encodeURIComponent(slug)}` : `/${tool}`;
}
