import type { JSX } from "@solidjs/web";

import { Select, SettingsGroup, SettingsRow, Switch, ThemeCards } from "@/kit";
import { appearance, type Theme, updateAppearance } from "@/lib/appearance";
import { useShell } from "@/modules/shell";

import { SettingsPage } from "./settings-page";

const SIZES = [
	{ value: "0.9", label: "90% · Small" },
	{ value: "1", label: "100% · Default" },
	{ value: "1.1", label: "110% · Large" },
	{ value: "1.2", label: "120% · Larger" },
	{ value: "1.3", label: "130%" },
	{ value: "1.5", label: "150%" },
	{ value: "2", label: "200%" },
];

/** The three device preferences the product exposes. Update only the chosen key: previous
 * customizations are not cleared on load or by changing another preference. */
export function AppearanceScreen(): JSX.Element {
	const shell = useShell();
	const scale = () => String(appearance().uiScale);
	const options = () =>
		SIZES.some((option) => option.value === scale())
			? SIZES
			: [
					...SIZES,
					{ value: scale(), label: `${Math.round(appearance().uiScale * 100)}% · Custom` },
				];
	return (
		<SettingsPage
			title="Appearance"
			description="Choose how Grid looks and moves on this device."
			subtitle="This device"
		>
			<SettingsGroup
				plain
				title="Theme"
				description="System follows your device’s light or dark setting."
			>
				<ThemeCards<Theme>
					label="Theme"
					value={appearance().theme}
					onChange={(theme) => updateAppearance({ theme })}
					options={[
						{ value: "system", label: "System", look: "split" },
						{ value: "light", label: "Light", look: "light" },
						{ value: "dark", label: "Dark", look: "dark" },
					]}
				/>
			</SettingsGroup>
			<SettingsGroup title="Accessibility">
				<SettingsRow inline label="Text size" description="Scales text and controls together.">
					<Select
						label="Text size"
						look={shell.desktop() ? "pill" : "value"}
						value={scale()}
						groups={[{ options: options() }]}
						onChange={(value) => {
							const size = Number(value);
							if (Number.isFinite(size)) updateAppearance({ uiScale: size });
						}}
					/>
				</SettingsRow>
				<SettingsRow inline label="Reduce motion" description="Use less animation as you navigate.">
					<Switch
						label="Reduce motion"
						checked={appearance().reduceMotion}
						onChange={(reduceMotion) => updateAppearance({ reduceMotion })}
					/>
				</SettingsRow>
			</SettingsGroup>
		</SettingsPage>
	);
}
