import Image from "next/image";
import type { screens } from "../data/tour";

export function Screen({
	name,
	alt,
	priority = false,
	small = false,
}: {
	name: (typeof screens)[number]["name"];
	alt: string;
	priority?: boolean;
	small?: boolean;
}) {
	return (
		<>
			{(["light", "dark"] as const).map((theme) => (
				<Image
					key={theme}
					src={`/screens/${name}-${theme}.webp`}
					alt={alt}
					width={1600}
					height={1000}
					unoptimized
					loading={priority ? "eager" : "lazy"}
					className={`h-auto w-full rounded-[inherit] ${theme === "light" ? "block dark:hidden" : "hidden dark:block"} ${small ? "" : "home-shot"}`}
				/>
			))}
		</>
	);
}
