import Image from "next/image";
import { BrandMark } from "@/components/brand";
import { SITE, STUDIO } from "../data/landing.data";
export function SiteFooter() {
	return (
		<footer className="home-footer">
			<section>
				<Image
					unoptimized
					src="/landing/art3.webp"
					width={627}
					height={627}
					alt=""
					className="w-40 mix-blend-multiply sm:w-64 dark:invert dark:mix-blend-screen"
				/>
				<div>
					<h2>
						Still wondering if Grid
						<br />
						fits your workflow?
					</h2>
					<p className="my-4 text-muted-foreground">
						Explore the source or ask a question on GitHub.
					</p>
					<a href={SITE.repoUrl}>View on GitHub ↗</a>
					<a href={`${SITE.repoUrl}/issues`}>Open issues ↗</a>
				</div>
			</section>
			<div className="home-links">
				<div>
					<a
						className="inline-flex items-center gap-2 text-xl font-semibold text-foreground"
						href="#top"
					>
						<BrandMark />
						Grid
					</a>
					<p>
						A shared workspace for people
						<br />
						and coding agents.
					</p>
				</div>
				<div>
					<strong>Product</strong>
					<a href="#overview">Overview</a>
					<a href="#features">Features</a>
					<a href="#install">Install</a>
					<a href="#faq">FAQ</a>
				</div>
				<div>
					<strong>Resources</strong>
					<a href={SITE.repoUrl}>GitHub</a>
					<a href={SITE.docsUrl}>Setup guide</a>
					<a href={STUDIO.gridPage}>About Grid</a>
				</div>
				<div>
					<strong>Creator</strong>
					<a href="https://shabirkhan.rabtx.dev/">Shabir Khan</a>
					<a href={STUDIO.url}>{STUDIO.name}</a>
				</div>
			</div>
			<div className="mx-auto flex w-[90%] max-w-6xl justify-between border-t py-6 text-sm text-muted-foreground">
				<span>MIT / Apache-2.0</span>
				<a href="#top">Back to top ↑</a>
			</div>
		</footer>
	);
}
