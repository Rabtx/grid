import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createMemo, createUniqueId, For, Show } from "solid-js";

import { Popover } from "@/kit";
import { ScreenState } from "@/kit/screen-state";
import { workspaceHref } from "@/lib/active-workspace";
import { checkObservation, type LegacyRun } from "@/lib/project-attempt-facts";
import { ShellSlot } from "@/modules/shell";

import { examplePull, pullLabel, stepInfo } from "./blueprint-data";
import "./mobile-blueprint-run.css";

function glyph(name: string): string {
	return "/grid2/blueprints/mobile/" + name + ".svg";
}

type StepKey = (typeof stepInfo)[number]["key"];
type Step = { caption: string; mark: "passed" | "review" | "blocked" };

const example: Record<StepKey, Step> = {
	scope: { caption: "Approved requirement v3", mark: "passed" },
	work: { caption: "Candidate " + pullLabel(examplePull), mark: "passed" },
	mobile: { caption: "Passed · recording", mark: "passed" },
	api: { caption: "Passed · assertion", mark: "passed" },
	review: { caption: "Waiting for an independent reviewer", mark: "review" },
	integration: { caption: "Blocked until this candidate is accepted", mark: "blocked" },
};

function recordedSteps(run: LegacyRun | null, candidatePull: number | null): Record<StepKey, Step> {
	const work = candidatePull
		? "Candidate " + pullLabel(candidatePull)
		: run?.submittedForReview
			? "Submitted for review"
			: "No verified candidate recorded";
	return {
		scope: { caption: "Approved revision not recorded", mark: "blocked" },
		work: { caption: work, mark: "blocked" },
		mobile: { caption: "Recording not captured", mark: "blocked" },
		api: { caption: "Assertion not captured", mark: "blocked" },
		review: { caption: "Independent decision not recorded", mark: "blocked" },
		integration: { caption: "Integration and release not recorded", mark: "blocked" },
	};
}

const runStates: Readonly<Record<string, string>> = {
	queued: "Teammate queued",
	planning: "Teammate planning",
	plan_ready: "Plan ready",
	working: "Teammate working",
	review: "Teammate submitted",
	needs_you: "Teammate needs attention",
	stopped: "Teammate stopped",
};

/** Figma 115:7060. This is a read-only inspection of the selected candidate, not a new engine. */
export function MobileBlueprintRun(props: {
	project: string;
	projectName: string;
	run: LegacyRun | null;
	sample: boolean;
	older: boolean;
	loading: boolean;
	error?: string;
	retry: () => void;
	modeHref: string;
}): JSX.Element {
	const navigate = useNavigate();
	const pathDescription = createUniqueId();
	const projectPath = () => encodeURIComponent(props.project);
	const issueHref = () => {
		const number = props.run?.taskNumber;
		return Number.isSafeInteger(number) && Number(number) > 0
			? workspaceHref("/board/" + projectPath() + "/tasks/" + number)
			: undefined;
	};
	const pull = () => {
		if (props.sample) return props.older ? null : examplePull;
		const checkpoint = props.run?.checkpoint;
		return checkpoint &&
			/^[a-f\d]{40}$/i.test(checkpoint.head) &&
			Number.isSafeInteger(checkpoint.pull) &&
			checkpoint.pull > 0
			? checkpoint.pull
			: null;
	};
	const pullHref = () => workspaceHref("/pulls/" + projectPath() + "/" + pull());
	const back = () => {
		if (window.history.length > 1) navigate(-1);
		else navigate("/board/" + projectPath(), { replace: true });
	};
	const waiting = () => props.sample && !props.older;
	const status = () =>
		props.sample
			? props.older
				? "Check failed"
				: "Awaiting human review"
			: props.run?.submittedForReview
				? "Submitted for review"
				: Object.hasOwn(runStates, props.run?.runState ?? "")
					? runStates[props.run?.runState ?? ""]
					: "Read-only record";
	const path = createMemo(() => {
		if (!props.sample) return recordedSteps(props.run, pull());
		if (!props.older) return example;
		return {
			...example,
			work: { caption: "Earlier candidate", mark: "blocked" },
			mobile: { caption: "Check failed · duplicate submission", mark: "blocked" },
			api: { caption: "Assertion not shown", mark: "blocked" },
			review: { caption: "No acceptance recorded", mark: "blocked" },
		} satisfies Record<StepKey, Step>;
	});
	return (
		<div class="bp-run" data-blueprint-run>
			<ShellSlot name="leading">
				<button
					type="button"
					class="bp-run-header-action grid-figma-icon-button focus-ring"
					aria-label="Back"
					onClick={back}
				>
					<img src={glyph("back")} alt="" />
				</button>
			</ShellSlot>
			<ShellSlot name="heading">
				<h1 class="bp-run-title grid-figma-route-title">Blueprint run</h1>
			</ShellSlot>
			<ShellSlot name="trailing">
				<Popover
					label="More Blueprint actions"
					title="Blueprint run"
					placement="bottom-end"
					triggerClass="bp-run-header-action grid-figma-icon-button focus-ring"
					trigger={<img src={glyph("more")} alt="" />}
				>
					{(close) => (
						<div class="bp-run-actions">
							<Show when={!props.sample && issueHref()}>
								{(href) => (
									<a href={href()} onClick={close}>
										Open issue
									</a>
								)}
							</Show>
							<a href={props.modeHref} onClick={close}>
								{props.sample ? "Return to project data" : "View the SchoolOS design example"}
							</a>
						</div>
					)}
				</Popover>
			</ShellSlot>
			<Show
				when={props.sample || props.run}
				fallback={
					<Show
						when={!props.loading}
						fallback={
							<ScreenState
								kind="loading"
								title="Loading project history"
								description="Reading recorded teammate attempts. Nothing will run."
							/>
						}
					>
						<Show
							when={props.error}
							fallback={
								<ScreenState
									kind="empty"
									title="No recorded candidate"
									description="This project has no readable history for the requested attempt."
									action={
										<a class="bp-run-link" href={props.modeHref}>
											View the SchoolOS design example
										</a>
									}
								/>
							}
						>
							{(error) => (
								<ScreenState
									kind="error"
									title="Project history unavailable"
									description={error()}
									action={
										<button type="button" class="bp-run-link" onClick={props.retry}>
											Retry read
										</button>
									}
								/>
							)}
						</Show>
					</Show>
				}
			>
				<div class="bp-run-summary">
					<p class="bp-run-location">
						{props.sample ? "SchoolOS / GRID-42" : props.projectName + " / " + props.run?.taskKey}
						<Show when={props.sample}>
							<span> · Design example</span>
						</Show>
					</p>
					<h2>
						{props.sample ? "Build · Attempt " + (props.older ? "01" : "02") : "Recorded attempt"}
					</h2>
					<p class="bp-run-description">
						{props.sample ? "Make homework uploads retry-safe" : props.run?.taskTitle}
					</p>
				</div>
				<div class="bp-run-status">
					<span class="bp-run-badge" data-waiting={waiting() ? "true" : undefined}>
						<Show when={waiting()}>
							<img src={glyph("waiting")} alt="" />
						</Show>
						{status()}
					</span>
					<Show when={pull()}>{(number) => <span>{pullLabel(number())}</span>}</Show>
				</div>
				<section class="bp-run-execution" aria-label="Execution path">
					<div class="bp-run-section-title">
						<h3>Execution path</h3>
						<span>{props.sample ? "Build v2" : "Recorded facts"}</span>
					</div>
					<p id={pathDescription} class="sr-only">
						Mobile and API checks branch from implementation and both precede human review.
					</p>
					<ol class="bp-run-steps" aria-describedby={pathDescription}>
						<For each={stepInfo}>
							{(info) => (
								<li data-step={info.key} data-mark={path()[info.key].mark}>
									<span class="bp-run-marker">
										<img src={glyph(path()[info.key].mark)} alt="" />
									</span>
									<div class="bp-run-step-copy">
										<h4>{info.title}</h4>
										<p>{path()[info.key].caption}</p>
									</div>
								</li>
							)}
						</For>
					</ol>
				</section>
				<section class="bp-run-boundary">
					<Show when={!props.sample && props.run}>{(run) => <p>{checkObservation(run())}</p>}</Show>
					<h3>{props.sample ? "If changes are requested" : "Read-only evidence"}</h3>
					<p>
						{props.sample
							? "A new attempt starts. This run has not been integrated or released."
							: "This record shows neither independent acceptance nor integration or release. Viewing it does not start a run."}
					</p>
				</section>
				<Show when={pull()}>
					{(number) => {
						const reference = () => (
							<>
								<img src={glyph("pull-request")} alt="" />
								<strong>Candidate pull request</strong>
								<span>#{number()}</span>
							</>
						);
						return (
							<Show when={!props.sample} fallback={<p class="bp-run-reference">{reference()}</p>}>
								<div>
									<a class="bp-run-reference focus-ring" href={pullHref()}>
										{reference()}
									</a>
									<p class="bp-run-revision">
										Recorded revision{" "}
										<code title={props.run?.checkpoint?.head}>
											{props.run?.checkpoint?.head.slice(0, 12)}
										</code>
									</p>
								</div>
							</Show>
						);
					}}
				</Show>
			</Show>
		</div>
	);
}
