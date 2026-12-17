import { render } from "@solidjs/web";
import { expect, it, vi } from "vitest";
import { CopyField } from "./settings";

for (const allowed of [true, false]) {
	it(
		allowed
			? "confirms a successful copy"
			: "selects text for native copy when device permissions refuse it",
		async () => {
			const writeText = vi.fn(async () => {
				if (!allowed) throw new Error("Clipboard unavailable");
			});
			const previous = Object.getOwnPropertyDescriptor(navigator, "clipboard");
			Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
			const root = document.createElement("div");
			document.body.append(root);
			const dispose = render(() => <CopyField label="Example code" value="sample" />, root);
			try {
				const button = root.querySelector("button")!;
				const input = root.querySelector("input")!;
				button.click();
				await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("sample"));
				if (allowed)
					await vi.waitFor(() => expect(button.getAttribute("aria-label")).toBe("Copied"));
				else {
					await vi.waitFor(() => expect(document.activeElement).toBe(input));
					expect(input.selectionStart).toBe(0);
					expect(input.selectionEnd).toBe(input.value.length);
					expect(button.getAttribute("aria-label")).toBe("Copy Example code");
				}
			} finally {
				dispose();
				root.remove();
				if (previous) Object.defineProperty(navigator, "clipboard", previous);
				else Reflect.deleteProperty(navigator, "clipboard");
			}
		},
	);
}
