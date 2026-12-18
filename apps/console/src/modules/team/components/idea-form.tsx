import { createSignal, For, Show } from "solid-js";
import {
	Button,
	CheckboxField,
	CloseIcon,
	Field,
	IconButton,
	Input,
	PlusIcon,
	Select,
	Textarea,
} from "@/kit";
import { requestId, type Choice, type Step, type Idea } from "../lib/planning";
import type { TeamMessage } from "../types/team.types";

export function IdeaForm(props: {
	me: string;
	choices: Choice[];
	projects: Choice[];
	source?: TeamMessage;
	original?: Idea;
	busy: boolean;
	onSubmit: (body: unknown) => void;
	onCancel: () => void;
}) {
	const original = props.original;
	const [title, setTitle] = createSignal(original?.title ?? "");
	const [summary, setSummary] = createSignal(
		original?.summary ?? props.source?.text.slice(0, 280) ?? "",
	);
	const [project, setProject] = createSignal(original?.existing ? original.slug : "");
	const [custom, setCustom] = createSignal("");
	const slug = () =>
		project() ||
		custom() ||
		title()
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.slice(0, 64)
			.replace(/^-|-$/g, "");
	const blank = (kind: string): Step => ({ kind, title: "", owner: props.me });
	const [steps, setSteps] = createSignal<Step[]>(original?.steps ?? [blank("Feature")]);
	const [reviewers, setReviewers] = createSignal<string[]>(
		original?.reviewers.filter(
			(id) => id !== props.me && props.choices.some((c) => c.value === id),
		) ?? [],
	);
	const id = requestId();
	const patch = (index: number, change: Partial<Step>) =>
		setSteps((list) => list.map((s, i) => (index === i ? { ...s, ...change } : s)));
	const valid = () =>
		title().trim() &&
		summary().trim() &&
		/^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$/.test(slug()) &&
		steps().every((step) => step.title.trim() && props.choices.some((c) => c.value === step.owner));
	const submit = () =>
		props.onSubmit({
			action: "propose",
			requestId: id,
			source: props.source?.id ?? original?.source,
			title: title(),
			summary: summary(),
			existing: !!project(),
			slug: slug(),
			steps: steps(),
			reviewers: reviewers(),
		});
	return (
		<section class="team-idea-form flex min-w-0 flex-col gap-5" aria-label="New proposal">
			<Show when={props.source}>
				<blockquote class="line-clamp-3 border-l-2 border-line-strong pl-3 text-body text-fg-muted [overflow-wrap:anywhere]">
					{props.source?.text}
				</blockquote>
			</Show>
			<Field label="Idea name">
				{(id) => (
					<Input
						id={id}
						maxlength={120}
						placeholder="Attendance by class"
						value={title()}
						onInput={(e) => setTitle(e.currentTarget.value)}
					/>
				)}
			</Field>
			<Field label="Goal">
				{(id) => (
					<Textarea
						id={id}
						maxlength={280}
						placeholder="What should change, and for whom?"
						value={summary()}
						onInput={(e) => setSummary(e.currentTarget.value)}
					/>
				)}
			</Field>
			<div class="grid min-w-0 gap-3 md:grid-cols-2">
				<div class="flex min-w-0 flex-col gap-1.5">
					<span class="text-body font-medium text-fg">Destination</span>
					<Select
						label="Destination"
						value={project()}
						onChange={setProject}
						groups={[{ options: [{ label: "New project", value: "" }, ...props.projects] }]}
					/>
				</div>
				<Show when={!project()}>
					<Field label="Project address" hint="2–64 lowercase letters, digits or dashes">
						{(id) => (
							<Input
								id={id}
								maxlength={64}
								value={custom()}
								placeholder={slug() || "attendance"}
								onInput={(e) => setCustom(e.currentTarget.value)}
							/>
						)}
					</Field>
				</Show>
			</div>
			<div class="flex flex-col gap-2">
				<h2 class="text-heading font-medium text-fg">Roadmap</h2>
				<For each={steps()} keyed={false}>
					{(step, index) => (
						<div class="team-step flex min-w-0 flex-col gap-2 lg:surface-card lg:p-3">
							<div class="flex min-w-0 items-center gap-2">
								<span class="text-caption text-fg-muted tabular-nums">{index + 1}</span>
								<Input
									aria-label={"Step " + (index + 1)}
									maxlength={180}
									value={step().title}
									placeholder="Describe the work"
									onInput={(e) => patch(index, { title: e.currentTarget.value })}
								/>
								<IconButton
									label={"Remove step " + (index + 1)}
									disabled={steps().length === 1}
									onClick={() => setSteps((list) => list.filter((_, i) => index !== i))}
								>
									<CloseIcon />
								</IconButton>
							</div>
							<div class="grid min-w-0 gap-2 sm:grid-cols-2">
								<Select
									label={"Type of step " + (index + 1)}
									value={step().kind}
									onChange={(kind) => patch(index, { kind })}
									groups={[
										{
											options: ["Research", "Feature", "Fix", "Test"].map((value) => ({
												value,
												label: value,
											})),
										},
									]}
								/>
								<Select
									label={"Owner of step " + (index + 1)}
									value={step().owner}
									onChange={(owner) => patch(index, { owner })}
									groups={[{ options: props.choices }]}
								/>
							</div>
						</div>
					)}
				</For>
				<Button
					size="sm"
					class="self-start"
					disabled={steps().length >= 20}
					onClick={() => setSteps((list) => [...list, blank("Test")])}
				>
					<PlusIcon size="sm" />
					Add step
				</Button>
			</div>
			<div>
				<h2 class="text-heading font-medium text-fg">Who needs to agree?</h2>
				<p class="mt-1 text-body text-fg-muted">
					You have a vote. Everyone you add must also agree before Grid creates the cards.
				</p>
				<div class="grid min-w-0 sm:grid-cols-2">
					<For
						each={props.choices.filter((p) => p.value !== props.me)}
						keyed={(choice) => choice.value}
					>
						{(choice) => (
							<CheckboxField
								label={choice().label}
								checked={reviewers().includes(choice().value)}
								onChange={(on) =>
									setReviewers((list) =>
										on ? [...list, choice().value] : list.filter((v) => v !== choice().value),
									)
								}
							/>
						)}
					</For>
				</div>
			</div>
			<div class="flex flex-wrap justify-end gap-2">
				<Button onClick={props.onCancel} disabled={props.busy}>
					Cancel
				</Button>
				<Button variant="primary" onClick={submit} disabled={props.busy || !valid()}>
					Share idea
				</Button>
			</div>
		</section>
	);
}
