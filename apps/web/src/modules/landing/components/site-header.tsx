import { BrandMark } from "@/components/brand";
import { ThemeToggle } from "@/components/motion/theme-toggle";
import { SITE } from "../data/landing.data";

export function SiteHeader() {
	return (
		<header className="absolute inset-x-0 top-4 z-10 px-2 sm:top-6">
			<nav aria-label="Main" className="floating-nav">
				<a
					href="#top"
					aria-label="Grid home"
					className="inline-flex items-center gap-1.5 font-semibold text-lg tracking-tight sm:text-xl"
				>
					<BrandMark />
					Grid
				</a>
				<a href="#overview" className="hidden sm:inline-flex">
					Overview
				</a>
				<a href="#features">Features</a>
				<a href="#faq" className={SITE.signInUrl ? "hidden sm:inline-flex" : ""}>
					FAQ
				</a>
				{SITE.signInUrl && <a href={SITE.signInUrl}>Sign in</a>}
				<ThemeToggle className="size-11 rounded-full hover:bg-muted" iconClassName="size-4" />
				<a href="#install" className="rounded-full bg-foreground px-3 text-background sm:px-6">
					Get Grid
				</a>
			</nav>
		</header>
	);
}
