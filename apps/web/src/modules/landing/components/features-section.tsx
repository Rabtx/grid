import Image from "next/image";
import { STUDIO } from "../data/landing.data";
import { Preview, Workflow } from "./preview";

const threadControls = [
	{
		title: "Choose a model",
		body: "Compare how much context each model can handle before choosing one for your task.",
		image: "picker",
		width: 446,
		height: 369,
		alt: "Grid’s model picker with opencode selected and context limits beside each model",
	},
	{
		title: "Start a crew",
		body: "Tell one agent what you need. It splits the work into tasks and hands each one to a crew member.",
		image: "attach",
		width: 254,
		height: 185,
		alt: "The plus menu with Start as a crew, file attachments and commands",
	},
	{
		title: "Keep edits separate",
		body: "Open a new Git worktree so the agent can make changes while you keep working in your folder.",
		image: "worktree",
		width: 316,
		height: 190,
		alt: "Grid’s branch picker with This folder and New worktree options",
	},
	{
		title: "Make Grid yours",
		body: "Pick an accent color, set the spacing and round the corners. Grid remembers your choices on this device.",
		image: "composer",
		width: 680,
		height: 250,
		alt: "A new Grid thread with pill-shaped prompts for writing tests and reviewing changes",
	},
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
			<section className="home-section" aria-labelledby="thread-heading">
				<Marble piece={2} />
				<h2 id="thread-heading">Before you send the first message</h2>
				<div className="thread-controls">
					{threadControls.map(({ title, body, image, width, height, alt }) => (
						<article key={image}>
							<div>
								<h3>{title}</h3>
								<p>{body}</p>
							</div>
							{(["light", "dark"] as const).map((theme) => (
								<Image
									key={theme}
									unoptimized
									src={`/landing/thread/${image}-${theme}.jpg`}
									className={theme === "light" ? "block dark:hidden" : "hidden dark:block"}
									width={width}
									height={height}
									alt={alt}
								/>
							))}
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
