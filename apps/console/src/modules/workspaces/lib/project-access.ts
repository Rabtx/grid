import { useWorkspaces } from "../context/workspaces-context";

/** Project creation requires a member or higher on the API. Unknown access is not permission. */
export function useProjectCreation(): () => boolean {
	const workspaces = useWorkspaces();
	return () => {
		const role = workspaces.current()?.role;
		return role === "owner" || role === "admin" || role === "member";
	};
}
