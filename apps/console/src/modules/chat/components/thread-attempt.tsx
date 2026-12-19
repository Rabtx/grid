import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, Show, untrack } from "solid-js";

import { Badge, Button, ButtonLink } from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import {
	checkObservation,
	fetchProjectAttemptFacts,
	type LegacyRun,
} from "@/lib/project-attempt-facts";
import { RunnerError } from "@/lib/runner-client";

type ReadResult = { key: string; attempt: LegacyRun | null; failed?: boolean };
type ThreadAttemptSource = {
	token: string | null;
	scope: string;
	workspaceId: string | null;
	project: string | null;
	sessionId: string;
};

/** One scoped read serves the issue breadcrumb and the linked evidence on both screen sizes. */
export function useThreadAttempt(props: ThreadAttemptSource) {
	const [read, setRead] = createSignal<ReadResult | null>(null);
	const [retry, setRetry] = createSignal(0);
	const bindingKey = createMemo(() =>
		JSON.stringify([props.workspaceId, props.scope, props.project, props.sessionId]),
	);
	const current = () => {
		const value = read();
		return value?.key === bindingKey() ? value : null;
	};
	createEffect(
		() => [bindingKey(), props.token, retry()] as const,
		([key, token]) => {
			setRead(null);
			const { workspaceId, project, scope, sessionId } = props;
			if (!workspaceId || !token || !project) return;
			let currentRead = true;
			const allowed = () =>
				currentRead && untrack(bindingKey) === key && untrack(() => props.token) === token;
			void fetchProjectAttemptFacts(token, scope, project, undefined, undefined, sessionId).then(
				(history) => {
					if (!allowed()) return;
					if (history?.project !== project || !Array.isArray(history.attempts)) {
						setRead({ key, attempt: null, failed: true });
						return;
					}
					const attempt =
						history.attempts.find(
							(item) =>
								item?.workspaceId === workspaceId &&
								item.project === project &&
								Number.isSafeInteger(item.taskNumber) &&
								item.taskNumber > 0 &&
								typeof item.taskKey === "string" &&
								typeof item.taskTitle === "string",
						) ?? null;
					setRead({ key, attempt });
				},
				(error: unknown) => {
					if (!allowed()) return;
					// Moved or inaccessible threads and older runners must not disclose prior records.
					const unavailable = error instanceof RunnerError && [403, 404].includes(error.status);
					setRead({ key, attempt: null, failed: !unavailable });
				},
			);
			return () => {
				currentRead = false;
			};
		},
	);
	return {
		attempt: () => current()?.attempt ?? null,
		failed: () => Boolean(current()?.failed),
		retry: () => setRetry((value) => value + 1),
	};
}

/** Only a runner record tied to this exact authorized session can link an issue or show a checkpoint. */
export function ThreadAttempt(props: {
	project: string;
	evidence: ReturnType<typeof useThreadAttempt>;
}): JSX.Element {
	const projectPath = () => encodeURIComponent(props.project);
	return (
		<>
			<Show when={props.evidence.failed()}>
				<div class="grid2-thread-attempt-notice">
					<output>Could not load the linked attempt.</output>
					<Button type="button" size="sm" variant="ghost" onClick={props.evidence.retry}>
						Retry
					</Button>
				</div>
			</Show>
			<Show when={props.evidence.attempt()} keyed>
				{(item) => (
					<section class="grid2-thread-attempt" aria-label="Linked issue attempt">
						<header>
							<a
								class="focus-ring"
								href={workspaceHref("/board/" + projectPath() + "/tasks/" + item.taskNumber)}
							>
								<span>{item.taskKey}</span> {item.taskTitle}
							</a>
							<Show when={item.submittedForReview}>
								<Badge>Submitted</Badge>
							</Show>
						</header>
						<Show
							when={
								item.checkpoint &&
								typeof item.checkpoint.head === "string" &&
								item.checkpoint.head.length > 0 &&
								Number.isSafeInteger(item.checkpoint.pull) &&
								item.checkpoint.pull > 0
									? item.checkpoint
									: null
							}
							keyed
						>
							{(checkpoint) => {
								const href = () => workspaceHref("/pulls/" + projectPath() + "/" + checkpoint.pull);
								return (
									<>
										<div class="grid2-thread-attempt-meta hidden lg:flex">
											<span>
												Recorded revision{" "}
												<code title={checkpoint.head}>{checkpoint.head.slice(0, 12)}</code>
											</span>
											<ButtonLink href={href()} size="sm" variant="secondary">
												Open PR #{checkpoint.pull}
											</ButtonLink>
										</div>
										<a href={href()} class="grid2-thread-attempt-review focus-ring lg:hidden">
											<span>Review evidence</span>
											<small>
												PR #{checkpoint.pull} · {item.taskTitle}
											</small>
										</a>
									</>
								);
							}}
						</Show>
						<Show when={item.lastCheck}>
							<p>{checkObservation(item)}</p>
						</Show>
						<p>This record does not show acceptance, integration, or release.</p>
					</section>
				)}
			</Show>
		</>
	);
}
