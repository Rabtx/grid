import Image from "next/image";
import { STUDIO } from "../data/landing.data";
import { Preview, Workflow } from "./preview";

const cards = [
	[
		"Plan on the board",
		"Assign a card to a teammate or a coding agent.",
		"M3 3h18v18H3zM8 8v8m4-8v5m4-5v3",
	],
	[
		"Follow the work",
		"See each command and reply when an agent needs input.",
		"M21 11a9 9 0 0 1-12 9l-6 1 1.5-5A9 9 0 1 1 21 11ZM8 11h8",
	],
	[
		"Review changes",
		"Read the diff, checks, and comments before you merge.",
		"M5 8v8m14 0v-4q0-7-6-7m3-3-3 3 3 3M8 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M8 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
	],
] as const;

function Marble({ piece }: { piece: 1 | 2 }) {
	return (
		<div className="marble">
			<Image unoptimized src={`/landing/art${piece}.webp`} width={627} height={627} alt="" />
		</div>
	);
}

export function FeaturesSection() {
	return (
		<>
			<section className="home-section home-copy">
				<p className="eyebrow">Why Grid?</p>
				<h2>
					One board for people and agents.{" "}
					<span className="text-muted-foreground">One place to see what needs you.</span>
				</h2>
				<div className="mt-8 grid items-center gap-5 text-left sm:grid-cols-[30%_1fr] sm:gap-10">
					<Image
						alt=""
						unoptimized
						src="/landing/art0.webp"
						width={627}
						height={627}
						className="mx-auto w-40 mix-blend-multiply sm:w-full dark:mix-blend-screen dark:invert"
					/>
					<div>
						<p>
							You hand a bug to Claude Code. Codex picks up the tests. Half an hour later, one has a
							question and the other has a pull request.
						</p>
						<p className="mt-6">
							Open Grid to see both. Answer in the thread, read the diff, and check the test results
							alongside the original task.
						</p>
					</div>
				</div>
				<p className="mt-6 text-left">
					It all runs on <em>your own machine</em>. Open the workspace in a browser on your laptop
					or phone.
				</p>
			</section>
			<section className="home-section">
				<Marble piece={2} />
				<h2>From task to pull request</h2>
				<div className="home-cards">
					{cards.map(([title, text, path]) => (
						<article key={title}>
							<svg
								aria-hidden
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								strokeWidth="1.8"
								strokeLinecap="round"
								strokeLinejoin="round"
							>
								<path d={path} />
							</svg>
							<h3>{title}</h3>
							<p>{text}</p>
						</article>
					))}
				</div>
				<a className="home-cta" href="#features">
					Explore Grid <span aria-hidden>→</span>
				</a>
			</section>
			<Workflow />
			<section className="home-section home-copy creator">
				<Marble piece={1} />
				<p className="eyebrow">Behind Grid</p>
				<h2>
					Who built{" "}
					<span className="selected-name">
						Grid
						<svg viewBox="0 0 22 24" aria-hidden>
							<path d="M2 1v20l5-5 4 7 4-2-4-7h8z" />
						</svg>
					</span>
					?
				</h2>
				<p className="mt-10 font-medium">
					Shabir Khan is a full-stack engineer in Islamabad and the founder of {STUDIO.name}.
				</p>
				<p className="mt-6">
					He built Grid with the same agents it runs. Each took a task on the board, and Shabir
					reviewed the changes before merging them.
				</p>
				<a
					className="mt-6 inline-flex min-h-11 items-center text-base font-medium hover:underline"
					href={`${STUDIO.url}/writing/building-grid-with-the-agents-it-runs`}
				>
					Read the build story →
				</a>
			</section>
			<section id="features" className="home-section tour">
				<p className="eyebrow">Features</p>
				<h2>
					Take a closer look
					<br /> inside the workspace.
				</h2>
				<Preview gallery />
			</section>
		</>
	);
}
