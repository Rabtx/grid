import "./settings-workspace.css";
import { useLocation, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import {
	BackIcon,
	IconButton,
	iconButton,
	Menu,
	type MenuGroup,
	MoreIcon,
	SettingsColumn,
	Text,
	TextLink,
} from "@/kit";
import { activeWorkspace, workspaceHref } from "@/lib/active-workspace";
import { useWorkspaces } from "@/modules/workspaces";
import { ShellSlot, useShell } from "@/modules/shell";

import { settingsPageForPath } from "../lib/pages";

/** The shell names the location. Inside the actual document the current scope, title and
 * actions stay together, including when responsive navigation switches between panel and drawer. */
export function SettingsPage(props: {
	title: string;
	description?: string;
	/** Actions that apply to this page. */
	actions?: JSX.Element;
	/** The page menu: beside its document title on desktop, in the navigation bar on phones. */
	menu?: (phone: boolean) => JSX.Element;
	/** Under the title on phones (Owner · RabtX); the workspace's name when not given. */
	subtitle?: string;
	/** A page inside another (Connectors / GitHub): in the breadcrumb, and where back goes. */
	parent?: { label: string; href: string };
	children: JSX.Element;
}): JSX.Element {
	const navigate = useNavigate();
	const location = useLocation();
	const shell = useShell();
	const workspaces = useWorkspaces();
	const scope = () => {
		const group = settingsPageForPath(location.pathname)?.section;
		if (group === "You")
			return props.title === "Appearance" || props.title === "Keybindings"
				? "This device"
				: "Your account";
		// This identity comes from the URL. Rendering the document header must never wait for
		// another workspace request, or break a healthy Settings page if that request fails.
		const workspace = activeWorkspace();
		return workspace ? `${group ?? "Workspace"} · ${workspace}` : (group ?? "Workspace");
	};
	return (
		<div class="settings-workspace flex min-h-0 flex-1 flex-col">
			<ShellSlot name="crumb">
				<Show when={props.parent} fallback={props.title}>
					{(parent) => (
						<>
							<TextLink href={workspaceHref(parent().href)} tone="subtle">
								{parent().label}
							</TextLink>
							<Text as="span" tone="subtle" aria-hidden="true">
								{" / "}
							</Text>
							{props.title}
						</>
					)}
				</Show>
			</ShellSlot>
			<ShellSlot name="actions">
				{/* This slot suppresses unrelated global actions. The active document owns its actions. */}
				<span aria-hidden="true" />
			</ShellSlot>
			{/* Phones: the page's menu on the right, or nothing (never another screen's action). */}
			<ShellSlot name="trailing">
				{props.menu?.(true) ?? <span aria-hidden="true" class="size-11 shrink-0" />}
			</ShellSlot>
			<ShellSlot name="heading">
				<div class="flex min-w-0 flex-col items-center">
					<Text as="span" tone="strong" weight="medium" size="body-lg" truncate>
						{props.parent?.label ?? "Settings"}
					</Text>
					<Text size="caption" tone="subtle" truncate>
						{props.subtitle ?? workspaces.current()?.name ?? "Workspace"}
					</Text>
				</div>
			</ShellSlot>
			<ShellSlot name="leading">
				<IconButton
					label={props.parent ? `Back to ${props.parent.label}` : "Back to Settings"}
					variant="secondary"
					shape="round"
					size="lg"
					onClick={() => navigate(props.parent?.href ?? "/settings")}
				>
					<BackIcon />
				</IconButton>
			</ShellSlot>
			<SettingsColumn
				title={props.title}
				description={props.description}
				context={scope()}
				actions={
					props.menu && shell.desktop() ? (
						<>
							{props.actions}
							{props.menu(false)}
						</>
					) : (
						props.actions
					)
				}
			>
				{props.children}
			</SettingsColumn>
		</div>
	);
}

/** A settings page's ⋯ menu, drawn for the desktop top bar or the phone's round button. */
export function settingsMenu(
	label: string,
	groups: readonly MenuGroup[],
	onSelect: (id: string) => void,
): (phone: boolean) => JSX.Element {
	return (phone) => (
		<Menu
			label={label}
			title={phone ? label : undefined}
			trigger={<MoreIcon />}
			triggerClass={
				phone
					? iconButton({ size: "lg", shape: "round", variant: "secondary" })
					: iconButton({ size: "sm" })
			}
			placement="bottom-end"
			groups={groups}
			onSelect={onSelect}
		/>
	);
}
