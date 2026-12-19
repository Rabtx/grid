import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, For, Show, untrack } from "solid-js";
import {
	Alert,
	ArrowUpIcon,
	AtIcon,
	Button,
	ChecklistIcon,
	CloseIcon,
	CodeIcon,
	Dialog,
	EditIcon,
	ImageIcon,
	Input,
	ListIcon,
	MaximizeIcon,
	Menu,
	MinimizeIcon,
	MoreIcon,
	notify,
	Select,
	TitleInput,
} from "@/kit";
import { useAuth } from "@/modules/auth";
import { useProjectCreation, useWorkspaces } from "@/modules/workspaces";

import { useWorkspace } from "../context/workspace-context";
import { statusName } from "../lib/workflow";
import { projectsService } from "../services/projects.service";
import type { TaskOwnerKind, TaskStatus } from "../types/project.types";

import { IssueGlyph, IssueStateMark } from "./issue-glyph";
import { MarkdownField } from "./markdown-field";
import "./issue-workbench.css";

type Owner = "none" | TaskOwnerKind;
const FORM_ID = "new-task-form";
const tools = [
	{
		id: "image",
		label: "Insert an image URL",
		prefix: "![",
		suffix: "](https://)",
		fallback: ImageIcon,
	},
	{
		id: "mention",
		label: "Insert @ text (no notification)",
		prefix: "@",
		suffix: "",
		fallback: AtIcon,
	},
	{ id: "list", label: "Bulleted list", prefix: "- ", suffix: "", fallback: ListIcon },
	{ id: "checklist", label: "Checklist", prefix: "- [ ] ", suffix: "", fallback: ChecklistIcon },
	{
		id: "code",
		label: "Code block",
		prefix: "\n\x60\x60\x60\n",
		suffix: "\n\x60\x60\x60\n",
		fallback: CodeIcon,
	},
	{ id: "quote", label: "Quote", prefix: "> ", suffix: "", fallback: undefined },
] as const;

/** Figma 123:8709 and 123:10634. One project-scoped draft across viewport changes. */
export function NewTaskDialog(): JSX.Element {
	const auth = useAuth();
	const memberships = useWorkspaces();
	const workspace = useWorkspace();
	const canEdit = useProjectCreation();
	const [title, setTitle] = createSignal("");
	const [description, setDescription] = createSignal("");
	const [status, setStatus] = createSignal<TaskStatus>("backlog");
	const [owner, setOwner] = createSignal<Owner>("none");
	const [ownerName, setOwnerName] = createSignal("");
	const [another, setAnother] = createSignal(false);
	const [pending, setPending] = createSignal(false);
	const [error, setError] = createSignal<string | null>(null);
	const [expanded, setExpanded] = createSignal(false);
	const [preview, setPreview] = createSignal(false);
	let input: HTMLInputElement | undefined;
	let editor: HTMLTextAreaElement | undefined;
	let draftScope: string | undefined;
	const scope = () =>
		JSON.stringify([
			auth.user()?.id,
			memberships.current()?.id,
			workspace.activeSlug() ?? workspace.currentSlug(),
		]);

	createEffect(
		() => (workspace.newTaskOpen() ? ([scope(), workspace.newTaskDefaults()] as const) : null),
		(change) => {
			if (!change) return;
			const [key, defaults] = change;
			if (draftScope !== key) {
				reset();
				draftScope = key;
			}
			setError(null);
			if (untrack(() => !title().trim() && !description().trim())) {
				setStatus(defaults.status ?? "backlog");
				setOwner(defaults.ownerKind ?? "none");
				setOwnerName(defaults.ownerName ?? "");
			}
			queueMicrotask(() => input?.focus({ preventScroll: true }));
		},
	);
	function reset(): void {
		setTitle("");
		setDescription("");
		setPreview(false);
	}
	function close(): void {
		workspace.setNewTaskOpen(false);
	}
	function insert(which: (typeof tools)[number]): void {
		const before = editor?.selectionStart ?? description().length;
		const after = editor?.selectionEnd ?? before;
		const text = description();
		const selected = text.slice(before, after);
		const at = before + which.prefix.length;
		setPreview(false);
		setDescription(
			text.slice(0, before) + which.prefix + selected + which.suffix + text.slice(after),
		);
		queueMicrotask(() => {
			editor?.focus({ preventScroll: true });
			editor?.setSelectionRange(
				selected ? at + selected.length : at,
				selected ? at + selected.length : at,
			);
		});
	}
	async function submit(): Promise<void> {
		const trimmed = title().trim();
		const token = auth.token();
		const slug = workspace.activeSlug() ?? workspace.currentSlug();
		if (!trimmed || !token || !slug || !canEdit() || pending()) return;
		const requestScope = scope();
		setError(null);
		setPending(true);
		try {
			const task = await projectsService.createTask(token, slug, {
				title: trimmed,
				description: description().trim() ? description() : null,
				status: status(),
				ownerKind: owner() === "none" ? null : (owner() as TaskOwnerKind),
				ownerName: owner() === "none" ? null : ownerName().trim() || null,
			});
			if (scope() !== requestScope) return;
			reset();
			workspace.refreshTasks();
			notify({
				title: "Added " + task.key + " to " + statusName(workspace.workflow(), task.status),
				action: {
					label: "Open",
					run: () => {
						if (scope() === requestScope) workspace.openTask(task.number);
					},
				},
			});
			if (another()) input?.focus({ preventScroll: true });
			else close();
		} catch (cause) {
			if (scope() === requestScope)
				setError(cause instanceof Error ? cause.message : "Could not add the issue");
		} finally {
			setPending(false);
		}
	}
	const projectName = () =>
		workspace.activeProject()?.name ?? workspace.activeSlug() ?? workspace.currentSlug();
	const submitDisabled = () => !title().trim() || !canEdit() || pending();
	const moreItems = () => [
		{
			id: "add",
			label: "Add another",
			description: "Keep the composer open after creating this issue.",
			trailing: another() ? "✓" : undefined,
		},
		{ id: "preview", label: preview() ? "Edit description" : "Preview Markdown" },
	];
	function editOption(id: string) {
		if (id === "add") setAnother((value) => !value);
		else if (id === "preview") setPreview((value) => !value);
	}
	return (
		<Dialog
			open={workspace.newTaskOpen() && canEdit()}
			onClose={close}
			title={"New issue" + (projectName() ? " in " + projectName() : "")}
			width="46.875rem"
			bare
		>
			<form
				id={FORM_ID}
				data-g2-new-issue
				data-expanded={expanded() ? "true" : "false"}
				onSubmit={(event) => {
					event.preventDefault();
					void submit();
				}}
			>
				<header class="g2-compose-issue-top">
					<span class="g2-compose-issue-mode">
						<IssueGlyph name="composer-issue" fallback={<EditIcon />} /> Issue
					</span>
					<button
						type="button"
						class="g2-compose-issue-close focus-ring"
						aria-label="Close composer"
						onClick={close}
					>
						<span class="g2-compose-phone-mark">
							<IssueGlyph name="composer-close" fallback={<CloseIcon />} />
						</span>
						<span class="g2-compose-desk-mark">
							<IssueGlyph name="composer-desktop-close" fallback={<CloseIcon />} />
						</span>
					</button>
					<span class="g2-compose-issue-workspace">
						<IssueGlyph name="composer-workspace" />
						<span>{memberships.current()?.name ?? "Grid workspace"}</span>
					</span>
					<button
						type="button"
						class="g2-compose-issue-expand focus-ring"
						aria-label={expanded() ? "Restore composer size" : "Expand composer"}
						aria-pressed={expanded() ? "true" : "false"}
						onClick={() => setExpanded(!expanded())}
					>
						<Show when={!expanded()} fallback={<MinimizeIcon />}>
							<IssueGlyph name="composer-expand" fallback={<MaximizeIcon />} />
						</Show>
					</button>
					<button
						type="submit"
						class="g2-compose-phone-submit focus-ring"
						disabled={submitDisabled()}
						aria-label={pending() ? "Creating issue" : "Create issue"}
					>
						<IssueGlyph name="composer-submit" fallback={<ArrowUpIcon />} />
					</button>
				</header>
				<div class="g2-compose-issue-surface">
					<TitleInput
						ref={(el: HTMLInputElement) => {
							input = el;
						}}
						value={title()}
						onInput={(event) => setTitle(event.currentTarget.value)}
						placeholder="Issue title"
						aria-label="Issue title"
						maxlength={200}
						enterkeyhint="next"
					/>
					<MarkdownField
						label="Description"
						value={description()}
						onInput={setDescription}
						onSubmit={() => void submit()}
						rows={3}
						compact
						preview={preview()}
						placeholder="Add description…"
						editorRef={(el) => {
							editor = el;
						}}
					/>
					<Show when={error()}>{(message) => <Alert tone="danger" title={message()} />}</Show>
					<div class="g2-compose-issue-properties">
						<Select<TaskStatus>
							label="Starting status"
							sheetTitle="Starting status"
							look="pill"
							placement="top-start"
							groups={[
								{
									options: workspace
										.workflow()
										.filter((state) => !state.hidden || state.key === status())
										.map((state) => ({
											value: state.key,
											label: state.name,
											icon: (
												<IssueStateMark status={state.key} category={state.category} responsive />
											),
										})),
								},
							]}
							value={status()}
							onChange={setStatus}
						/>
						<span class="g2-compose-unavailable" title="Priority isn't stored on Grid issues yet">
							<IssueGlyph name="composer-priority" /> Priority
						</span>
						<Select<Owner>
							label="Owner type"
							sheetTitle="Assignee"
							look="pill"
							placement="top-start"
							groups={[
								{
									options: [
										{
											value: "none",
											label: "Assignee",
											icon: <IssueGlyph name="composer-assignee" />,
										},
										{ value: "human", label: "Person" },
										{ value: "agent", label: "Agent" },
									],
								},
							]}
							value={owner()}
							onChange={setOwner}
						/>
						<span
							class="g2-compose-unavailable g2-compose-project"
							title="Issues are created in the current project"
						>
							<IssueGlyph name="composer-project" /> {projectName() || "Project"}
						</span>
						<span
							class="g2-compose-unavailable g2-compose-label"
							title="Labels aren't stored on Grid issues yet"
						>
							<IssueGlyph name="composer-label" /> Labels
						</span>
						<Menu
							label="More issue options"
							title="Issue options"
							placement="top-end"
							triggerClass="g2-compose-issue-more focus-ring"
							trigger={<IssueGlyph name="composer-more" fallback={<MoreIcon />} />}
							groups={[{ items: moreItems() }]}
							onSelect={editOption}
						/>
						<Show when={owner() !== "none"}>
							<Input
								aria-label="Owner name"
								placeholder={owner() === "agent" ? "Agent name" : "Person’s name"}
								value={ownerName()}
								onInput={(event) => setOwnerName(event.currentTarget.value)}
							/>
						</Show>
						<Button
							type="submit"
							size="sm"
							variant="primary"
							class="g2-compose-desktop-submit"
							disabled={submitDisabled()}
						>
							{pending() ? "Creating…" : "Create issue"}
						</Button>
					</div>
				</div>
				<div class="g2-compose-format" aria-label="Description formatting">
					<For each={tools}>
						{(which) => (
							<button
								type="button"
								class="focus-ring"
								aria-label={which.label}
								title={which.label}
								onClick={() => insert(which)}
							>
								<IssueGlyph
									name={"composer-" + which.id}
									fallback={which.fallback ? <which.fallback /> : <span aria-hidden="true">❞</span>}
								/>
							</button>
						)}
					</For>
				</div>
			</form>
		</Dialog>
	);
}
