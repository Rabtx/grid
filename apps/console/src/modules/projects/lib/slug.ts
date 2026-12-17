/** "My App_v2" → "my-app-v2": what the API accepts as a project slug. */
export function slugify(name: string): string {
	return name
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[^\w\s-]/g, "")
		.replace(/[\s_]+/g, "-")
		.replace(/-+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, 64)
		.replace(/-$/, "");
}

/** A valid default that does not collide with any of this workspace's other project links. */
export function availableProjectSlug(name: string, taken: ReadonlySet<string>): string {
	const generated = slugify(name);
	const base = !generated ? "project" : generated.length === 1 ? `${generated}-project` : generated;
	let slug = base;
	for (let n = 2; taken.has(slug); n++) {
		const suffix = `-${n}`;
		slug = base.slice(0, 64 - suffix.length).replace(/-$/, "") + suffix;
	}
	return slug;
}
