import { AGENTS, PERMISSIONS, SITE } from "../data/landing.data";
const questions = [
	["What is Grid?", SITE.summary],
	[
		"Which agents can I use?",
		`Grid works with ${AGENTS.slice(0, -1).join(", ")}, and other agents that support the Agent Client Protocol (ACP). It uses the sign-ins you already have on your machine.`,
	],
	[
		"Can I use Grid from my phone?",
		"Yes. Open Grid in your mobile browser or install it as a web app. You can get a notification when an agent needs an answer. Your terminal keeps running on the host machine.",
	],
	[
		"Can I choose what agents are allowed to do?",
		`Choose Allow, Ask, or Never for each action. These include ${PERMISSIONS.map((p) => p.toLowerCase()).join(", ")}.`,
	],
	[
		"Is Grid free to use?",
		"Grid is open source under the MIT or Apache 2.0 license. You provide the machine and your own agent accounts. Hosting and model providers may charge separately.",
	],
] as const;
export function PrinciplesSection() {
	return (
		<section id="faq" className="home-section questions">
			<h2>In case you have questions</h2>
			{questions.map(([title, answer]) => (
				<details key={title}>
					<summary>{title}</summary>
					<p>{answer}</p>
				</details>
			))}
			<details>
				<summary>How do I get started?</summary>
				<p>
					Follow the{" "}
					<a className="underline" href="#install">
						installation steps
					</a>
					, open Grid in your browser, then add a project and connect an agent.
				</p>
			</details>
		</section>
	);
}
