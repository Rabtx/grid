import type { JSX } from "@solidjs/web";

/** Describe an existing control on the phone sheet; desktop keeps its original toolbar layout. */
export function ThreadSetting(props: { label: string; children: JSX.Element }): JSX.Element {
	return (
		<span class="chat-setting-slot contents">
			<span class="chat-setting-label hidden" aria-hidden="true">
				{props.label}
			</span>
			{props.children}
		</span>
	);
}
