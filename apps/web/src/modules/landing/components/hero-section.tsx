import Image from "next/image";
import { AGENTS } from "../data/landing.data";
import { Preview } from "./preview";

export function HeroSection() {
	return (
		<>
			<section className="home-hero">
				<div className="flex items-center justify-center gap-3 font-medium text-neutral-600 sm:text-lg dark:text-neutral-300">
					<span className="flex -space-x-1.5">
						{AGENTS.slice(0, 4).map((agent, i) => (
							<Image
								key={agent}
								alt=""
								src={`/landing/bot${i}.webp`}
								width={32}
								height={32}
								unoptimized
								className="rounded-full border-2 border-background"
							/>
						))}
					</span>
					Now in public beta
				</div>
				<h1>
					<span className="text-neutral-500 dark:text-neutral-400">One workspace for</span> <br />
					your team and your <br />
					AI coding agents.
				</h1>
				<p className="mx-auto mt-5 max-w-xs text-balance text-[17px] text-foreground/80 sm:max-w-none sm:text-xl">
					Assign tasks, follow live threads, and review code in one place.
				</p>
				<a href="#install" className="home-cta">
					Get Grid <span aria-hidden>→</span>
				</a>
				<p className="mt-11 text-sm sm:mt-14 sm:text-base">Works with your favorite agents</p>
				<div className="agent-marks">
					{AGENTS.slice(0, 4).map((name, i) => (
						<span key={name}>
							<svg viewBox="0 0 24 24" aria-hidden>
								{i === 0 && (
									<path
										fill="currentColor"
										d="m10 11-8-4 1-2 8 5-5-8 2-1 4 9 1-10 2 .4-1.5 9.6L20 2l1.6 1.7-7 7L24 8v2l-9 2 9 2-1 2-8.5-3 6.5 7-2 1-5.6-7 2.1 9.3-2.3.3-1.1-9.4L9 24l-2-1 3.5-9-8.2 6-1-2 8-5.2-9 1L0 11z"
									/>
								)}
								{i === 1 &&
									[0, 60, 120, 180, 240, 300].map((angle) => (
										<path
											key={angle}
											transform={`rotate(${angle} 12 12)`}
											stroke="currentColor"
											strokeWidth="1.95"
											fill="none"
											d="M5.3 9.6a5.9 5.9 0 0 1 10.6-5.3M5.3 9.6l6.7 3.9"
										/>
									))}
								{i === 2 && (
									<path fill="currentColor" fillRule="evenodd" d="M2 1h20v22H2zM7 6v12h10V6z" />
								)}
								{i === 3 && (
									<path
										fill="currentColor"
										d="M12 0C13 7 17 11 24 12Q13.5 13.5 12 24 10.5 13.5 0 12 10.5 10.5 12 0"
									/>
								)}
							</svg>
							{name}
						</span>
					))}
				</div>
			</section>
			<Preview />
		</>
	);
}
