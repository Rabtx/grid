"use client";
import Image from "next/image";
import { useRef, useState, type KeyboardEvent, type TouchEvent } from "react";
import { screens, workflow } from "../data/tour";
import { Screen } from "./screen";

function useSlider(length: number) {
	const [index, select] = useState(0);
	const touch = useRef<{ x: number; y: number } | null>(null);
	const step = (delta: number) => select((last) => (last + length + delta) % length);
	const gestures = {
		onKeyDown(event: KeyboardEvent) {
			if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
				event.preventDefault();
				step(event.key === "ArrowRight" ? 1 : -1);
			}
		},
		onTouchStart(event: TouchEvent) {
			const point = event.touches[0];
			touch.current =
				event.touches.length === 1 && point ? { x: point.clientX, y: point.clientY } : null;
		},
		onTouchEnd(event: TouchEvent) {
			const start = touch.current;
			const point = event.changedTouches[0];
			touch.current = null;
			if (!start || !point) return;
			const dx = point.clientX - start.x;
			if (Math.abs(dx) > Math.max(45, Math.abs(point.clientY - start.y) * 1.5))
				step(dx > 0 ? -1 : 1);
		},
	};
	return { index, select, step, gestures, length };
}
function Pager({ slider, label }: { slider: ReturnType<typeof useSlider>; label: string }) {
	return (
		<div className="home-pager">
			<button type="button" aria-label={`Previous ${label}`} onClick={() => slider.step(-1)}>
				←
			</button>
			<span aria-live="polite">
				0{slider.index + 1}
				<span className="text-muted-foreground"> / 0{slider.length}</span>
			</span>
			<button type="button" aria-label={`Next ${label}`} onClick={() => slider.step(1)}>
				→
			</button>
		</div>
	);
}

export function Preview({ gallery = false }: { gallery?: boolean }) {
	const slider = useSlider(screens.length);
	const current = screens[slider.index] ?? screens[0];
	const modal = useRef<HTMLDialogElement>(null);
	function show(index: number) {
		slider.select(index);
		modal.current?.showModal();
	}
	return (
		<>
			{gallery ? (
				<div className="shot-grid">
					{screens.map(({ name, title }, i) => (
						<button
							key={name}
							type="button"
							aria-label={`View details for ${title}`}
							aria-haspopup="dialog"
							onClick={() => show(i)}
						>
							<Screen name={name} alt="" small />
							<span>
								{title}
								<small>View details</small>
							</span>
						</button>
					))}
				</div>
			) : (
				<section
					id="overview"
					className="board-preview"
					aria-label="Workspace previews"
					aria-roledescription="carousel"
					{...slider.gestures}
				>
					<button
						type="button"
						className="block w-full cursor-zoom-in rounded-xl"
						aria-haspopup="dialog"
						aria-label={`Enlarge ${current.title} preview`}
						onClick={() => show(slider.index)}
					>
						<Screen key={current.name} name={current.name} alt={current.title} priority />
					</button>
					<Pager label="preview" slider={slider} />
				</section>
			)}
			<dialog
				ref={modal}
				className="home-dialog"
				aria-label={current.title}
				onKeyDown={slider.gestures.onKeyDown}
			>
				<div className="flex items-center justify-between pb-4">
					<h3 className="font-medium text-2xl">{current.title}</h3>
					<button
						type="button"
						className="size-11 rounded-full border text-2xl"
						aria-label="Close details"
						onClick={() => modal.current?.close()}
					>
						×
					</button>
				</div>
				<div className="overflow-auto rounded-xl border" key={current.name}>
					<Screen name={current.name} alt={current.title} />
				</div>
				<p className="mx-auto my-5 max-w-xl text-balance">{current.body}</p>
				<Pager slider={slider} label="feature" />
			</dialog>
		</>
	);
}

export function Workflow() {
	const slider = useSlider(workflow.length);
	const step = workflow[slider.index] ?? workflow[0];
	return (
		<section className="home-section workflow" aria-label="Sample workflow" {...slider.gestures}>
			<p className="eyebrow">A sample workflow</p>
			<h2>
				How a bug fix moves
				<br /> through Grid
			</h2>
			<article aria-live="polite">
				<p>{step.body}</p>
				<div className="mt-6 flex items-center gap-3 text-base">
					<Image
						unoptimized
						className="rounded-full"
						src={`/landing/bot${slider.index}.webp`}
						width={48}
						height={48}
						alt=""
					/>
					<div>
						<strong className="font-medium">{step.title}</strong>
						<p className="text-muted-foreground text-sm">
							Step {slider.index + 1} of {slider.length}
						</p>
					</div>
				</div>
			</article>
			<Pager slider={slider} label="step" />
		</section>
	);
}
