import { createSignal, Show } from "solid-js";
import { Avatar, RoleMark, Field, Input, Textarea, Button, Alert, ButtonLink } from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { useAuth } from "@/modules/auth";
import { useWorkspaces } from "@/modules/workspaces";
import { mayDo } from "@/modules/workspaces/lib/members";
import { planning, type ProfileCard } from "../lib/planning";

export function Portrait(props: {
	card?: ProfileCard;
	role: { name: string; icon: string };
	size?: "sm" | "lg";
}) {
	return (
		<Show when={props.card?.photo} fallback={<RoleMark icon={props.role.icon} size={props.size} />}>
			<Avatar
				name={props.role.name}
				src={props.card?.photo}
				size={props.size === "lg" ? "xl" : props.size === "sm" ? "sm" : "lg"}
			/>
		</Show>
	);
}

// Crop locally so the runner never receives the original image or its metadata.
async function thumbnail(file: File) {
	if (file.size > 8_000_000 || !["image/webp", "image/jpeg", "image/png"].includes(file.type))
		throw new Error("Choose a PNG, JPEG or WebP under 8 MB.");
	const bitmap = await createImageBitmap(file);
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = 128;
	const side = Math.min(bitmap.width, bitmap.height);
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("Your browser could not resize the picture.");
	ctx.drawImage(
		bitmap,
		(bitmap.width - side) / 2,
		(bitmap.height - side) / 2,
		side,
		side,
		0,
		0,
		128,
		128,
	);
	bitmap.close();
	return canvas.toDataURL("image/jpeg", 0.84);
}
export function ProfileDetails(props: {
	id: string;
	name: string;
	card?: ProfileCard;
	onSaved: () => void;
}) {
	const agent = () => props.id.startsWith("agent:");
	const auth = useAuth(),
		spaces = useWorkspaces();
	const canEdit = () => {
		const ws = spaces.current();
		return (
			ws &&
			ws.role !== "viewer" &&
			(agent()
				? mayDo("startAgents", ws.role, ws.customRole, ws.settings)
				: props.id === "human:" + auth.user()?.id)
		);
	};
	const [edit, setEdit] = createSignal<ProfileCard | null>(null);
	const [error, setError] = createSignal("");
	const [busy, setBusy] = createSignal(false);
	function change(patch: Partial<ProfileCard>) {
		setEdit((current) => (current ? { ...current, ...patch } : null));
	}
	async function upload(file: File) {
		setBusy(true);
		setError("");
		try {
			change({ photo: await thumbnail(file) });
		} catch (e) {
			setError(e instanceof Error ? e.message : "Could not load photo");
		} finally {
			setBusy(false);
		}
	}
	async function save() {
		const token = auth.token(),
			card = edit();
		if (!token || !card || card.id !== props.id) return;
		setBusy(true);
		setError("");
		try {
			await planning.act(token, { action: "profile", ...card });
			props.onSaved();
			setEdit(null);
		} catch (e) {
			setError(e instanceof Error ? e.message : "Could not save profile");
		} finally {
			setBusy(false);
		}
	}
	return (
		<div class="team-profile-notes flex min-w-0 flex-col gap-2 text-body text-fg-muted [overflow-wrap:anywhere]">
			<Show
				when={edit() && edit()?.id === props.id}
				fallback={
					<>
						<Show when={props.card?.skills}>
							<div class="team-fact">
								<span class="team-fact-label">Expertise</span>
								<p>{props.card?.skills}</p>
							</div>
						</Show>
						<Show when={props.card?.context}>
							<div class="team-fact">
								<span class="team-fact-label">Working notes</span>
								<p class="whitespace-pre-wrap">{props.card?.context}</p>
							</div>
						</Show>
						<Show when={canEdit()}>
							<button
								type="button"
								class="focus-ring min-h-11 self-start text-caption text-accent hover:underline md:min-h-7"
								onClick={() => {
									setError("");
									setEdit(
										props.card ?? {
											id: props.id,
											photo: "",
											specialty: "",
											skills: "",
											context: "",
										},
									);
								}}
							>
								{agent() ? "Edit picture and team notes" : "Edit my team profile"}
							</button>
						</Show>
					</>
				}
			>
				<div class="team-profile-form flex min-w-0 flex-col gap-3 lg:surface-card lg:p-3">
					<Show
						when={agent()}
						fallback={
							<>
								<ButtonLink href={workspaceHref("/settings/profile")} size="sm" class="self-start">
									Change name or photo
								</ButtonLink>
								<Field label="Team role">
									{(id) => (
										<Input
											id={id}
											value={edit()?.specialty}
											maxlength={100}
											placeholder="Product designer"
											onInput={(e) => change({ specialty: e.currentTarget.value })}
										/>
									)}
								</Field>
							</>
						}
					>
						<div class="flex flex-wrap items-center gap-2">
							<Avatar name={props.name} src={edit()?.photo} size="xl" />
							<input
								type="file"
								aria-label="Profile picture"
								accept="image/png,image/jpeg,image/webp"
								class="min-w-0 max-w-full flex-1 text-caption"
								disabled={busy()}
								onChange={(e) => {
									const file = e.currentTarget.files?.[0];
									if (file) void upload(file);
								}}
							/>
							<Show when={edit()?.photo}>
								<Button size="sm" onClick={() => change({ photo: "" })}>
									Remove
								</Button>
							</Show>
						</div>
					</Show>
					<Field label="Expertise">
						{(id) => (
							<Input
								id={id}
								maxlength={300}
								value={edit()?.skills}
								placeholder="Research, interviews, prototyping"
								onInput={(e) => change({ skills: e.currentTarget.value })}
							/>
						)}
					</Field>
					<Field
						label="Working notes"
						hint="Visible to people and agents when planning. Keep private details out."
					>
						{(id) => (
							<Textarea
								id={id}
								maxlength={1200}
								value={edit()?.context}
								placeholder="What should the team remember when working with you?"
								onInput={(e) => change({ context: e.currentTarget.value })}
							/>
						)}
					</Field>
					<Show when={error()}>
						<Alert title={error()} tone="danger" />
					</Show>
					<div class="flex flex-wrap justify-end gap-2">
						<Button disabled={busy()} onClick={() => setEdit(null)}>
							Cancel
						</Button>
						<Button disabled={busy()} variant="primary" onClick={() => void save()}>
							Save profile
						</Button>
					</div>
				</div>
			</Show>
		</div>
	);
}
