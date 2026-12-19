import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import {
	checkObservation,
	checkPolicy,
	type LegacyRun,
	type ProjectHistory,
} from "@/lib/project-attempt-facts";
import { workspaceHref } from "@/lib/active-workspace";
import {
	asset,
	examplePull,
	graphEdges,
	pullLabel,
	sampleStatus,
	stepInfo,
} from "./blueprint-data";

export type PanelProps = {
	sample: boolean;
	project: string;
	projectName: string;
	model: ProjectHistory | null;
	run: LegacyRun | null;
	older: boolean;
	select: (id: string) => void;
	href: (view: "graph" | "pulse", change?: Record<string, string | undefined>) => string;
};
function Legend(props: { children: JSX.Element }) {
	return <p class="bp-footnote">{props.children}</p>;
}
function Line(props: { title: string; children: JSX.Element }) {
	return (
		<div class="bp-fact">
			<strong>{props.title}</strong>
			<p>{props.children}</p>
		</div>
	);
}
export function GraphPanel(props: PanelProps) {
	const isExample = () => props.sample && !props.older;
	return (
		<>
			<div class="bp-heading">
				<div>
					<h1>
						Build <small>{props.sample ? "v2" : "Blueprint"}</small>
					</h1>
					<p>
						{props.sample
							? "SchoolOS  /  GRID-42  /  " + (props.older ? "Attempt 01" : "Attempt 02")
							: props.projectName + "  /  Blueprint preview"}
					</p>
					<p>
						{props.sample
							? "Make homework uploads retry-safe"
							: "Explore the Build workflow. This graph does not start an agent."}
					</p>
				</div>
				<span class="bp-pill" data-tone={isExample() ? "warn" : undefined}>
					{isExample() ? "Awaiting human review" : "Read-only preview"}
				</span>
			</div>
			<div class="bp-graph-layout">
				<section class="bp-card bp-graph-card">
					<div class="bp-graph-header">
						<div>
							<h3>Orchestration</h3>
							<p>6 steps · 2 checks in parallel</p>
						</div>
						<span>{props.sample ? "Run preview" : "Template preview"}</span>
					</div>
					<section class="bp-graph-scroll" aria-label="Scrollable connected workflow">
						<div class="bp-map">
							<For each={graphEdges}>
								{(edge) => <img class="bp-edge" data-edge={edge} src={asset(edge)} alt="" />}
							</For>
							<For each={stepInfo}>
								{(s, i) => (
									<div
										class="bp-node"
										data-selected={s.key === "review" ? "true" : undefined}
										data-step={s.key}
									>
										<Show when={s.key !== "scope"}>
											<img
												class="bp-port bp-port-left"
												src={asset(s.key === "review" ? "ConnectionPort1" : "ConnectionPort")}
												alt=""
											/>
										</Show>
										<small
											data-tone={
												isExample()
													? ["good", "accent", "good", "good", "warn", "muted"][i()]
													: "muted"
											}
										>
											{s.seq} · {isExample() ? sampleStatus[i()] : "template"}
										</small>
										<strong>{s.title}</strong>
										<span>
											{isExample() && s.key === "scope"
												? "Requirement v3"
												: isExample() && s.key === "work"
													? "Backend engineer"
													: s.short}
										</span>
										<Show when={s.key !== "integration" && s.key !== "review"}>
											<img class="bp-port bp-port-right" src={asset("ConnectionPort")} alt="" />
										</Show>
										<Show when={s.key === "review"}>
											<a
												class="bp-node-link"
												href="#blueprint-review-step"
												aria-label="Read Human review step"
												onClick={(event) => {
													event.preventDefault();
													document.getElementById("blueprint-review-step")?.focus();
												}}
											/>
										</Show>
									</div>
								)}
							</For>
							<span class="bp-map-label bp-map-join">Both checks join before review.</span>
							<span class="bp-map-label bp-map-accept">If accepted</span>
							<span class="bp-map-label bp-map-change">Changes requested → new attempt</span>
							<span class="bp-map-label bp-map-key">
								Solid: execution and evidence · Dashed: return for changes
							</span>
						</div>
					</section>
				</section>
				<aside
					class="bp-card bp-detail"
					aria-label="Selected graph step"
					id="blueprint-review-step"
					tabindex="-1"
				>
					<small>Selected step</small>
					<h3>Human review</h3>
					<p>Waits for both recorded checks.</p>
					<hr />
					<h4>Inputs</h4>
					<Show
						when={isExample()}
						fallback={<p>Candidate, approved requirement, mobile check and API check.</p>}
					>
						<p class="bp-graph-inputs">
							<span>Candidate {pullLabel(examplePull)}</span>
							<span>Approved requirement v3</span>
							<span>Mobile check + API check</span>
						</p>
					</Show>
					<h4>Decision</h4>
					<p>An independent reviewer accepts this revision or requests changes.</p>
					<h4 data-tone="good">If accepted</h4>
					<p>Eligible for integration checks. Release is a separate decision.</p>
					<h4 data-tone="warn">If changes requested</h4>
					<p>Start a new attempt and recheck the affected evidence.</p>
					<div class="bp-detail-foot">
						{props.sample
							? "Not integrated or released"
							: "A template is not evidence of execution."}
					</div>
				</aside>
			</div>
			<Legend>
				{props.sample
					? "Sample run · Preview of the orchestration graph, not a live execution."
					: "Blueprint preview · This template is not a recorded run."}
			</Legend>
		</>
	);
}
export function PulsePanel(props: PanelProps) {
	return (
		<>
			<div class="bp-heading">
				<div>
					<h1>
						<img class="bp-title-icon" src={asset("DashboardGlyphMark1")} alt="" /> Project pulse
					</h1>
					<p>
						{props.sample
							? "Make homework uploads retry-safe. Follow the evidence from the reported issue to a review decision."
							: "Follow recorded evidence from an issue to the decision. Missing facts stay unrecorded."}
					</p>
				</div>
			</div>
			<div class="bp-pulse-filters">
				<label>
					<img src={asset("FilterMark")} alt="" /> <span>Filter</span>
					<select
						aria-label="Filter attempts"
						value={props.sample ? (props.older ? "01" : "02") : (props.run?.attemptId ?? "")}
						onChange={(ev) => props.select(ev.currentTarget.value)}
					>
						<Show
							when={props.sample}
							fallback={
								<>
									<option value="" disabled>
										Choose an attempt
									</option>
									<For each={props.model?.attempts ?? []}>
										{(r) => (
											<option value={r.attemptId}>
												{r.taskKey}: {r.taskTitle}
											</option>
										)}
									</For>
								</>
							}
						>
							<option value="02">Attempt 02</option>
							<option value="01">Attempt 01</option>
						</Show>
					</select>
				</label>
				<span>{props.sample ? "SchoolOS" : props.projectName}</span>
				<Show when={props.sample || props.run}>
					<span>{props.sample ? "GRID-42" : props.run?.taskKey}</span>
				</Show>
				<Show when={props.sample}>
					<span>Attempt {props.older ? "01" : "02"}</span>
				</Show>
				<i>{props.sample ? "Sample workspace  /  Synthetic records" : "Recorded project data"}</i>
			</div>
			<div class="bp-pulse-grid">
				<section class="bp-card bp-facts">
					<small>
						{props.sample
							? props.older
								? "Earlier attempt"
								: "Candidate under review"
							: props.run?.submittedForReview
								? "Submitted for review"
								: "Recorded attempt"}
					</small>
					<h2>
						{props.sample
							? "Attempt " + (props.older ? "01" : "02")
							: (props.run?.taskKey ?? "No recorded candidate")}
					</h2>
					<p>
						{props.sample
							? props.older
								? "Check failed"
								: `Submitted  /  Build v2  /  ${pullLabel(examplePull)}`
							: (props.run?.taskTitle ?? "No candidate evidence is available.")}
					</p>
				</section>
				<section class="bp-card bp-facts">
					<small>Governing requirement</small>
					<h2>
						{props.sample ? "Homework upload reliability" : "Requirement revision not recorded"}
					</h2>
					<p>
						{props.sample
							? "Approved revision v3  /  One submission per upload"
							: "Card text is not a versioned requirement approval."}
					</p>
				</section>
				<section class="bp-card bp-facts bp-pulse-middle">
					<h3>{props.sample ? "Stored submissions after a retry" : "Observed outcomes"}</h3>
					<p>
						{props.sample
							? "The response is dropped after the server saves."
							: "No scenario measurement is recorded on legacy teammate runs."}
					</p>
					<Show when={props.sample}>
						<figure aria-label="Attempt 01 produced two rows; Attempt 02 produced one">
							<span class="bp-chart-axis" aria-hidden="true">
								<span>2</span>
								<span>1</span>
								<span>0</span>
							</span>
							<div class="bp-bars">
								<div>
									<small>2 rows</small>
									<b></b>
									<span>Attempt 01</span>
								</div>
								<div>
									<small>1 row</small>
									<b></b>
									<span>Attempt 02</span>
								</div>
							</div>
						</figure>
						<p data-tone={props.older ? "bad" : "good"}>
							{props.older
								? "● Check failed on Attempt 01: two stored submissions."
								: "● Verified on Attempt 02: one stored submission."}
						</p>
					</Show>
				</section>
				<section class="bp-card bp-facts bp-pulse-middle">
					<h3>Evidence package</h3>
					<Show when={!props.sample && props.run}>
						{(run) => (
							<>
								<p>{checkObservation(run())}</p>
								<p>{checkPolicy(props.model?.currentRequiredChecks)}</p>
							</>
						)}
					</Show>
					<p>
						{props.sample && !props.older
							? "Two artifacts tied to the same candidate."
							: "Evidence must identify the tested candidate."}
					</p>
					<hr />
					<Show
						when={props.sample && !props.older}
						fallback={
							<Line title={props.run?.checkpoint ? "Past GitHub checks" : "Evidence not recorded"}>
								{props.run?.checkpoint
									? `${pullLabel(props.run.checkpoint.pull)} at ${props.run.checkpoint.head}`
									: "No attributable recording or server assertion is available for this attempt."}
							</Line>
						}
					>
						<div class="bp-art">
							<img src={asset("MobileGlyphMark")} alt="" />
							<Line title="Phone recording">Retry after a lost response / Attempt 02</Line>
						</div>
						<div class="bp-art">
							<img src={asset("CaptureGlyphDocument")} alt="" />
							<Line title="Server assertion">
								Exactly one record persisted / {pullLabel(examplePull)}
							</Line>
						</div>
					</Show>
					<hr />
					<Line title="Outside approved scope">
						{props.sample
							? "Late submissions are not covered by revision v3. Track that request separately or revise the requirement."
							: "No approved scope or exclusions are captured in this record."}
					</Line>
				</section>
				<section class="bp-card bp-next">
					<div>
						<small>Next decision</small>
						<h3>
							{props.sample && !props.older
								? "Independent acceptance is pending"
								: "Independent decision not recorded"}
						</h3>
						<p>
							{props.sample && !props.older
								? "A project lead can review this candidate. Nothing has been integrated or released."
								: "Review recorded facts. This view cannot approve or publish."}
						</p>
					</div>
					<Show
						when={props.sample}
						fallback={
							<Show when={props.run}>
								{(r) => (
									<a
										href={workspaceHref(
											"/board/" + encodeURIComponent(props.project) + "/tasks/" + r().taskNumber,
										)}
									>
										Open issue
									</a>
								)}
							</Show>
						}
					>
						<a href={props.href("graph")}>Open review</a>
					</Show>
				</section>
			</div>
			<Legend>
				Evidence is revision-specific. A new commit invalidates affected checks and decisions.
			</Legend>
		</>
	);
}
