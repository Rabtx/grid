import type { JSX } from "@solidjs/web";
import { For } from "solid-js";
import { ProgressBar } from "@/kit";
import type { MachineStatus } from "../services/machine.service";

export function OperationsSnapshot(props: {
	rows: readonly { label: string; value: string; hint?: string }[];
}): JSX.Element {
	return (
		<dl class="runtime-snapshot" aria-label="Recent activity">
			<For each={props.rows}>
				{(row) => (
					<div title={row.hint}>
						<dt>{row.label}</dt>
						<dd>{row.value}</dd>
					</div>
				)}
			</For>
		</dl>
	);
}

/** One scannable unit instead of three competing status cards. */
export function MachineSnapshot(props: { machine: MachineStatus }): JSX.Element {
	const gb = (bytes: number) => `${Math.round(bytes / 1024 ** 3)} GB`;
	const percent = (part: number, total: number) =>
		Math.min(100, Math.max(0, (100 * part) / Math.max(1, total)));
	const rows = () => {
		const m = props.machine.info;
		return [
			{ label: "CPU", value: `${m.cpuPercent}% · ${m.cores} cores`, percent: m.cpuPercent },
			{
				label: "Memory",
				value: `${gb(m.memory.usedBytes)} of ${gb(m.memory.totalBytes)}`,
				percent: percent(m.memory.usedBytes, m.memory.totalBytes),
			},
			{
				label: "Disk free",
				value: `${gb(m.disk.freeBytes)} of ${gb(m.disk.totalBytes)}`,
				percent: percent(m.disk.freeBytes, m.disk.totalBytes),
			},
		];
	};
	return (
		<section class="runtime-resources" aria-label="Machine resources">
			<h2>Resources</h2>
			<dl>
				<For each={rows()}>
					{(row) => (
						<div>
							<dt>{row.label}</dt>
							<dd>{row.value}</dd>
							<div class="col-span-full">
								<ProgressBar value={row.percent / 100} label={row.label} />
							</div>
						</div>
					)}
				</For>
			</dl>
		</section>
	);
}
