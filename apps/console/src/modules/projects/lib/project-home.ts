export const PROJECT_HOME_MATCH = /^\/home\/projects\/[^/]+$/;

export function projectHomePath(slug: string): string {
	return `/home/projects/${encodeURIComponent(slug)}`;
}
