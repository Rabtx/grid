import type { JSX } from "@solidjs/web";

/** Drawn for the phone bar: the selected state changes the ink, not the icon's position. */
export function PhoneSymbol(props: { name: "home" | "team" | "more" | "menu" }): JSX.Element {
	const shapes = {
		menu: () => <path d="M3 7.7h17M3 15.7h10" />,
		home: () => (
			<>
				<path
					class="phone-symbol-line"
					d="M3.3 10.7c0-.9.4-1.6 1.1-2.2l6.1-5a2.4 2.4 0 0 1 3 0l6.1 5c.7.6 1.1 1.3 1.1 2.2v8a2 2 0 0 1-2 2h-4.1v-5.3a2.6 2.6 0 0 0-5.2 0v5.3H5.3a2 2 0 0 1-2-2z"
				/>
				<path
					class="phone-symbol-solid"
					fill="currentColor"
					stroke="none"
					d="M2.4 10.4c0-1 .5-2 1.3-2.6l6.4-5.2a3 3 0 0 1 3.8 0l6.4 5.2c.8.6 1.3 1.6 1.3 2.6v8.5a2.8 2.8 0 0 1-2.8 2.8h-4.1a1.5 1.5 0 0 1-1.5-1.5v-4a1.2 1.2 0 0 0-2.4 0v4a1.5 1.5 0 0 1-1.5 1.5H5.2a2.8 2.8 0 0 1-2.8-2.8z"
				/>
			</>
		),
		team: () => (
			<>
				<g class="phone-symbol-line">
					<circle cx="9" cy="8" r="3.5" />
					<path d="M2.4 20v-1.9c0-3 2.9-5.1 6.6-5.1s6.6 2.1 6.6 5.1V20M16.1 4.8a3.4 3.4 0 0 1 0 6.4m1.6 2.1c2.7.6 4.1 2.4 4.1 4.8V20" />
				</g>
				<g class="phone-symbol-solid" stroke="none" fill="currentColor">
					<circle cx="9" cy="7.7" r="4" />
					<path d="M1.5 19c0-4 3.3-6.5 7.5-6.5s7.5 2.5 7.5 6.5c0 1.2-.8 1.9-2.1 1.9H3.6c-1.3 0-2.1-.7-2.1-1.9zM16 4.4a3.6 3.6 0 1 1 0 7.1 5.7 5.7 0 0 0 0-7.1zm1 8.7c3.6.1 5.5 2.6 5.5 5.7 0 1.2-.7 2-2 2h-2.6c.3-.5.4-1.1.4-1.8 0-2.3-.7-4.3-2.3-5.9z" />
				</g>
			</>
		),
		more: () => (
			<g class="phone-symbol-dots">
				<circle cx="6.8" cy="6.8" r="3.4" />
				<circle cx="17.2" cy="6.8" r="3.4" />
				<circle cx="6.8" cy="17.2" r="3.4" />
				<circle cx="17.2" cy="17.2" r="3.4" />
			</g>
		),
	};
	return (
		<svg
			class="phone-symbol"
			viewBox="0 0 24 24"
			aria-hidden="true"
			fill="none"
			stroke="currentColor"
			stroke-width={props.name === "menu" ? 2.2 : 1.9}
			stroke-linejoin="round"
			stroke-linecap="round"
		>
			{shapes[props.name]()}
		</svg>
	);
}

/** Grid's tools, not miniature toolbar buttons. Each silhouette is recognizable without its color. */
export function LauncherSymbol(props: { path: string; fallback: () => JSX.Element }): JSX.Element {
	const cut = "var(--phone-symbol-cut, var(--phone-material, var(--kit-surface)))";
	const shapes: Record<string, () => JSX.Element> = {
		"/inbox": () => (
			<>
				<path
					opacity=".55"
					d="M3.5 4.1A2.7 2.7 0 0 1 6.1 2.5h11.8a2.7 2.7 0 0 1 2.6 1.6l2.2 8.2H1.3z"
				/>
				<path d="M2 10h5.7l2.2 3.2h4.2l2.2-3.2H22v8.6a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3z" />
			</>
		),
		"/chat": () => (
			<>
				<path
					opacity=".55"
					d="M8 1.8h11.5a3.8 3.8 0 0 1 3.8 3.8v6.5c0 1.8-1.2 3.5-3.1 3.7v3.3L15 15.9H8a3.8 3.8 0 0 1-3.8-3.8V5.6A3.8 3.8 0 0 1 8 1.8z"
				/>
				<path d="M4.7 6.6h10.7a3.9 3.9 0 0 1 3.9 3.9v5.3a3.9 3.9 0 0 1-3.9 3.9H9l-5.7 3.1v-3.3a3.6 3.6 0 0 1-2.5-3.7v-5.3a3.9 3.9 0 0 1 3.9-3.9z" />
				<g fill={cut}>
					<circle cx="5.9" cy="13" r="1" />
					<circle cx="10" cy="13" r="1" />
					<circle cx="14.1" cy="13" r="1" />
				</g>
			</>
		),
		"/board": () => (
			<>
				<rect opacity=".48" x="1" y="2.8" width="22" height="18.4" rx="3.4" />
				<rect x="4.1" y="6" width="3.7" height="11.6" rx="1.3" />
				<rect x="10.15" y="6" width="3.7" height="7.4" rx="1.3" />
				<rect x="16.2" y="6" width="3.7" height="9.6" rx="1.3" />
			</>
		),
		"/files": () => (
			<>
				<path opacity=".62" d="M1.5 5.3a3 3 0 0 1 3-3h5.2l2.8 2.8H19a3 3 0 0 1 3 3v3H1.5z" />
				<path d="M1.5 8.2h18.4a2.6 2.6 0 0 1 2.6 2.6v7.6a2.9 2.9 0 0 1-2.9 2.9H4.4a2.9 2.9 0 0 1-2.9-2.9z" />
			</>
		),
		"/notes": () => (
			<>
				<rect
					opacity=".55"
					x="6.5"
					y="1.2"
					width="14.3"
					height="18.1"
					rx="2.5"
					transform="rotate(12 14 10)"
				/>
				<path d="M4.5 5h10.8l3.4 3.5V20a2.3 2.3 0 0 1-2.3 2.3H4.5A2.3 2.3 0 0 1 2.2 20V7.3A2.3 2.3 0 0 1 4.5 5z" />
				<path
					d="M6 12h8M6 15.5h5"
					fill="none"
					stroke={cut}
					stroke-width="1.45"
					stroke-linecap="round"
				/>
			</>
		),
		"/terminal": () => (
			<>
				<rect x="1.4" y="3.1" width="21.2" height="17.8" rx="4.3" />
				<path
					d="m6.3 8.3 3.8 3.7-3.8 3.7m7.1-.1h4.2"
					fill="none"
					stroke={cut}
					stroke-width="1.9"
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
			</>
		),
		"/pulls": () => (
			<>
				<path
					d="M6 5v14m5.8-13.5h3.5c1.8 0 3 1.2 3 3V18m-6.5-12.5L15 2.4m-3.2 3.1L15 8.6"
					fill="none"
					stroke="currentColor"
					stroke-width="2.8"
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
				<circle cx="6" cy="4.7" r="3" />
				<circle cx="6" cy="19.2" r="3" />
				<circle cx="18.2" cy="19.2" r="3" />
			</>
		),
		"/ship": () => (
			<>
				<path opacity=".5" d="M4.7 7.2 12 2l7.3 5.2V15H4.7z" />
				<path d="M1.7 12.5 12 9l10.3 3.5-2.1 5.4c-1.7 2.6-4.5 4.4-8.2 4.4s-6.5-1.8-8.2-4.4z" />
				<path d="M12 11.4v8" fill="none" stroke={cut} stroke-width="1.5" stroke-linecap="round" />
			</>
		),
		"/operate": () => (
			<>
				<rect opacity=".45" x="1" y="2.7" width="22" height="18.6" rx="4.5" />
				<path
					d="M2.7 13H7l2.8-6.2 3.8 10.4 2.4-5.6h5.3"
					fill="none"
					stroke="currentColor"
					stroke-width="2.25"
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
			</>
		),
		"/automations": () => (
			<>
				<circle opacity=".4" cx="12" cy="12" r="10.8" />
				<path d="m13.1 3.5-7 9.6c-.3.5 0 1 .6 1h4l-1 6.5 8.1-10.8c.4-.6.1-1.2-.6-1.2h-4.7z" />
			</>
		),
		"/memory": () => (
			<>
				<path opacity=".55" d="M2.3 6.5 12 1.4l9.7 5.1v2.1L12 13.7 2.3 8.6z" />
				<path d="m2.3 11 9.7 5.2 9.7-5.2v3.4L12 19.5l-9.7-5.1z" />
				<path opacity=".7" d="m2.3 16.8 9.7 5.1 9.7-5.1v1.9L12 23.5l-9.7-4.8z" />
			</>
		),
		"/agents": () => (
			<>
				<path d="M12 3v4" stroke="currentColor" stroke-width="2" />
				<circle cx="12" cy="2.8" r="1.9" />
				<rect x="1.5" y="6.6" width="21" height="14.5" rx="5.1" />
				<g fill={cut}>
					<rect x="6.3" y="11" width="2.5" height="4.8" rx="1.2" />
					<rect x="15.2" y="11" width="2.5" height="4.8" rx="1.2" />
				</g>
			</>
		),
		"/machines": () => (
			<>
				<rect opacity=".54" x="2.7" y="3.1" width="18.6" height="14.7" rx="2.5" />
				<rect x="5" y="5.5" width="14" height="9.7" rx="1" />
				<path d="M1.1 18.2h21.8a2.9 2.9 0 0 1-2.9 2.9H4a2.9 2.9 0 0 1-2.9-2.9z" />
			</>
		),
	};
	const draw = shapes[props.path];
	return draw ? (
		<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
			{draw()}
		</svg>
	) : (
		props.fallback()
	);
}
