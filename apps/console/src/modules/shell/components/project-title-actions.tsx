import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";

import { Menu, type MenuGroup, notify } from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { useWorkspace } from "@/modules/projects";
import { projectHomePath } from "@/modules/projects/lib/project-home";
import { useProjectCreation } from "@/modules/workspaces";

import { Grid2Glyph } from "./grid2-glyph";
import "./project-title-actions.css";

const assets = import.meta.glob<string>("../assets/project-actions/*.svg", {
	eager: true,
	import: "default",
	query: "?url&no-inline",
});

function ActionGlyph(props: { name: string }): JSX.Element {
	const src = assets[`../assets/project-actions/${props.name}.svg`];
	return src ? <img class="grid2-project-title-glyph" src={src} alt="" aria-hidden="true" /> : null;
}

/** A project-local menu; writes use the same permission and confirmation paths as the tree. */
export function ProjectTitleActions(props: { slug: string }): JSX.Element {
	const workspace = useWorkspace();
	const navigate = useNavigate();
	const canEdit = useProjectCreation();
	const make = (id: string, label: string, extra?: { disabled?: boolean; danger?: boolean }) => ({
		id,
		label,
		icon: <ActionGlyph name={id} />,
		...extra,
	});
	const groups = (): MenuGroup[] => [
		...(canEdit() ? [{ items: [make("rename", "Rename project")] }] : []),
		{ items: [make("copy", "Copy project link")] },
		{
			items: [
				make("new", "New thread"),
				...(canEdit() ? [make("customize", "Customize…"), make("folder", "Change folder")] : []),
			],
		},
		{
			items: [
				make("overview", "Project overview"),
				make("activity", "Project activity (not available)", { disabled: true }),
				make("files", "Open files"),
				make("pulls", "Open pull requests"),
				make("notes", "Open documents"),
				make("memory", "Open memory"),
			],
		},
		...(canEdit() ? [{ items: [make("remove", "Remove from Grid", { danger: true })] }] : []),
	];

	function run(id: string): void {
		const slug = props.slug;
		if (!workspace.projects().some((project) => project.slug === slug)) return;
		if (id === "copy") {
			const url = new URL(workspaceHref(projectHomePath(slug)), window.location.origin);
			void Promise.resolve()
				.then(() => navigator.clipboard.writeText(url.href))
				.then(
					() => notify({ title: "Link copied" }),
					() => notify({ title: "Could not copy project link" }),
				);
		} else if (id === "rename" || id === "customize" || id === "remove") {
			if (canEdit()) workspace.setProjectAction({ kind: id, slug });
		} else if (id === "folder") {
			if (canEdit()) workspace.chooseFolderFor(slug);
		} else if (id === "new") navigate(`/chat/${encodeURIComponent(slug)}/new`);
		else if (id === "overview") navigate(projectHomePath(slug));
		else if (id === "files" || id === "pulls" || id === "notes" || id === "memory") {
			navigate(`/${id}/${encodeURIComponent(slug)}`);
		}
	}

	return (
		<span class="grid2-project-title-actions">
			<Menu
				label="Project title actions"
				trigger={<Grid2Glyph name="more" />}
				triggerClass="grid2-icon focus-ring grid2-project-title-trigger"
				placement="bottom-start"
				width="grid2-project-title-menu"
				groups={groups()}
				onSelect={run}
			/>
		</span>
	);
}
