import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { CheckIcon, ChevronDownIcon, ChevronRightIcon } from "./icons";

import { MENU_ITEM } from "./menu";
import { type Placement, Popover, type PopoverControl } from "./popover";
import { DOCK_CHIP } from "./prompt-box";

export type SelectOption<T extends string> = {
	value: T;
	label: string;
	icon?: JSX.Element;
	description?: string;
	/** A tag after the label: New, Auto, Pro. */
	tag?: JSX.Element;
	disabled?: boolean;
};

export type SelectGroup<T extends string> = { label?: string; options: readonly SelectOption<T>[] };

/**
 * Pick one from a list: a trigger showing the choice, a panel of options with a check on the
 * current one, grouped when there are many. A bottom sheet on phones.
 */
export function Select<T extends string>(props: {
	label: string;
	/** Visible title and dismiss action on phones. */
	sheetTitle?: string;
	value: T;
	onChange: (value: T) => void;
	groups: readonly SelectGroup<T>[];
	placement?: Placement;
	width?: string;
	/**
	 * `field` looks like an input (forms); `chip` is a quiet toolbar chip (a board's filters); `dock`
	 * sits on the shelf under the composer with the branch and the role; `pill` is a filled pill
	 * sized to its choice (a settings row's value); `value` is the choice in quiet text with a
	 * chevron (a phone's settings row).
	 */
	look?: "field" | "chip" | "dock" | "pill" | "value";
	disabled?: boolean;
	/** Hands over a way to open it from code, e.g. the composer's `/mode` command. */
	control?: (control: PopoverControl) => void;
}): JSX.Element {
	const current = () =>
		props.groups.flatMap((group) => group.options).find((option) => option.value === props.value);
	const trigger = () =>
		props.look === "dock"
			? `${DOCK_CHIP} max-w-48`
			: props.look === "chip"
				? "focus-ring inline-flex h-kit-control-sm max-w-60 shrink-0 items-center gap-1.5 rounded-tile px-2 text-body text-fg-muted transition-colors duration-fast hover:bg-fill-strong hover:text-fg aria-expanded:bg-fill-strong aria-expanded:text-fg"
				: props.look === "value"
					? "focus-ring -mr-1 inline-flex max-w-48 shrink-0 items-center gap-1 rounded-control px-1 py-1.5 text-body text-fg-subtle"
					: props.look === "pill"
						? "focus-ring inline-flex h-kit-control max-w-72 shrink-0 items-center gap-1.5 rounded-pill bg-fill pr-3 pl-3.5 text-body text-fg transition-colors duration-fast hover:bg-fill-strong aria-expanded:bg-fill-strong disabled:opacity-50"
						: "surface-field focus-ring flex h-kit-control w-full items-center gap-2 px-3 text-left text-field text-fg disabled:opacity-50";

	return (
		<Popover
			label={props.label}
			title={props.sheetTitle}
			placement={props.placement}
			width={props.width ?? "md:w-72"}
			disabled={props.disabled}
			control={props.control}
			triggerClass={trigger()}
			trigger={
				<>
					<Show when={current()?.icon}>
						<span class="grid size-4 shrink-0 place-items-center">{current()?.icon}</span>
					</Show>
					<span class="min-w-0 flex-1 truncate">{current()?.label ?? props.label}</span>
					<Show
						when={props.look === "value"}
						fallback={<ChevronDownIcon class="size-3.5 shrink-0 text-fg-faint" />}
					>
						<ChevronRightIcon class="size-4 shrink-0 text-fg-faint" />
					</Show>
				</>
			}
		>
			{(close) => (
				<div class="flex flex-col p-1.5 md:p-1">
					<For each={props.groups}>
						{(group, index) => (
							<>
								<Show when={index() > 0}>
									<div class="-mx-1.5 my-1 h-px bg-line md:-mx-1" />
								</Show>
								<Show when={group.label}>
									<p class="px-2 pt-1.5 pb-1 text-caption text-fg-subtle">{group.label}</p>
								</Show>
								<For each={group.options}>
									{(option) => (
										<button
											type="button"
											disabled={option.disabled}
											aria-current={option.value === props.value ? "true" : undefined}
											onClick={() => {
												close();
												props.onChange(option.value);
											}}
											class={`${MENU_ITEM} h-auto min-h-kit-row py-1.5 text-fg hover:bg-fill aria-[current=true]:bg-fill-strong`}
										>
											<Show when={option.icon}>
												<span class="grid size-4 shrink-0 place-items-center">{option.icon}</span>
											</Show>
											<span class="flex min-w-0 flex-1 flex-col">
												<span class="flex items-center gap-1.5 truncate">
													{option.label}
													{option.tag}
												</span>
												<Show when={option.description}>
													<span class="truncate text-caption text-fg-subtle">
														{option.description}
													</span>
												</Show>
											</span>
											<Show when={option.value === props.value}>
												<CheckIcon class="size-4 shrink-0" />
											</Show>
										</button>
									)}
								</For>
							</>
						)}
					</For>
				</div>
			)}
		</Popover>
	);
}
