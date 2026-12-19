<script lang="ts">
import { diagramText, pipelineText } from "../../i18n/diagrams";
import type { Locale } from "../../i18n/translation";
import {
	type Durations,
	defaults,
	jobs,
	type Mode,
	maxMinutes,
	minMinutes,
	schedule,
} from "../../utils/diagrams/pipeline-timeline";
import DiagramFrame from "./DiagramFrame.svelte";

let { locale }: { locale: Locale } = $props();
const group = $props.id();
const text = $derived(pipelineText[locale]);
let mode = $state<Mode>("serial");
let durations = $state<Durations>({ ...defaults });
const result = $derived(schedule(durations, mode));
const pristine = $derived(mode === "serial" && jobs.every((job) => durations[job] === defaults[job]));
const saving = $derived(mode === "parallel" ? text.saving(result.saved) : "");
const status = $derived(`${text[mode]} · ${text.elapsed} ${text.minutes(result.total)} ${saving}`);
const explanation = $derived.by(() => {
	if (mode === "serial") return text.sequence;
	if (result.parallelFinish === "Lint") return text.lateLint;
	if (result.parallelFinish === "both") return text.tie;
	return text.concurrent;
});

// Both modes use the serial duration as their scale, so the saved time
// stays visible and changing modes never stretches the job bars.
const ticks = $derived.by(() => {
	const step = Math.ceil(result.serial / 6);
	const marks = [];
	for (let i = 0; i <= result.serial - step; i += step) marks.push(i);
	return [...marks, result.serial];
});
function percent(minutes: number) {
	return `${100 * minutes / result.serial}%`;
}
function reset() {
	mode = "serial";
	durations = { ...defaults };
}
</script>

<DiagramFrame
	title={diagramText[locale]["pipeline-timeline"].title}
	{locale}
	{status}
	{pristine}
	hint={text.hint}
	caption={text.caption}
	onreset={reset}
>
	<div class="simulation">
		<div class="toolbar">
			<fieldset class="modes">
				<legend class="sr-only">{text.mode}</legend>
				{#each ["serial", "parallel"] as option}
					<label>
						<input type="radio" name={group} value={option} bind:group={mode} />
						<span>{option === "serial" ? text.serial : text.parallel}</span>
					</label>
				{/each}
			</fieldset>
			<div class="metrics">
				<div class="result">
					<span>{text.elapsed}</span>
					<b>{result.total}</b>{text.unit}
				</div>
				{#if saving}<span class="saving">{saving}</span>{/if}
			</div>
		</div>

		<div class="timeline">
			<div class="labels">
				{#each result.rows as row (row.job)}
					<div>
						<b>{row.job}</b>
						<span>{text.range(row.start, row.end)}</span>
					</div>
				{/each}
			</div>
			<svg aria-hidden="true" width="100%" height="164">
				<defs>
					<marker id={`${group}-arrow`} markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto">
						<path d="M0,0 L5,3 L0,6" fill="none" stroke="var(--muted)" />
					</marker>
				</defs>
				{#each ticks as tick}
					<line x1={percent(tick)} x2={percent(tick)} y1="0" y2="138" class="gridline" />
					<text x={percent(tick)} y="157" text-anchor="middle">{tick}</text>
				{/each}
				{#if mode === "parallel"}
					<rect class="saved" x={percent(result.total)} y="0" width={percent(result.saved)} height="138" />
					<line class="finish" x1={percent(result.total)} x2={percent(result.total)} y1="0" y2="138" />
				{/if}
				{#each result.rows as row, index (row.job)}
					{#if row.start > 0}
						<line
							x1={percent(row.start)} x2={percent(row.start)}
							y1={index * 46 - 10} y2={index * 46 + 8}
							stroke="var(--muted)" marker-end={`url(#${group}-arrow)`}
						/>
					{/if}
					<rect
						data-job={row.job}
						x={percent(row.start)}
						y={index * 46 + 11}
						width={percent(row.duration)}
						height="24"
						rx="5"
					/>
				{/each}
			</svg>
		</div>
		<div class="explanation">{explanation}</div>

		<fieldset class="durations">
			<legend>{text.durations}</legend>
			<div class="sliders">
				{#each jobs as job}
					<label data-job={job}>
						<span>{job}</span>
						<b>{text.minutes(durations[job])}</b>
						<input
							type="range"
							min={minMinutes}
							max={maxMinutes}
							step="1"
							bind:value={durations[job]}
							aria-label={job}
							aria-valuetext={text.minutes(durations[job])}
							style:--fill={`${(durations[job] - minMinutes) * 100 / (maxMinutes - minMinutes)}%`}
						/>
					</label>
				{/each}
			</div>
		</fieldset>
	</div>
</DiagramFrame>

<style>
	.simulation {
		--build: light-dark(#4564c7, #92abff);
		--test: light-dark(#067266, #57d4ba);
		--lint: light-dark(#b0561b, #ffb270);
		--mono: "JetBrains Mono Variable", ui-monospace, monospace;
	}
	[data-job="Build"] { --job: var(--build); }
	[data-job="Test"] { --job: var(--test); }
	[data-job="Lint"] { --job: var(--lint); }
	fieldset { min-width: 0; }
	.toolbar, .metrics, .result, .modes, .explanation {
		display: flex;
		align-items: center;
	}
	.toolbar {
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-bottom: 1rem;
	}
	.modes {
		background: var(--panel);
		padding: 0.25rem;
		border-radius: 0.8rem;
		gap: 0.2rem;
	}
	.modes label {
		position: relative;
		flex: 1 0 auto;
		cursor: pointer;
	}
	.modes input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		cursor: pointer;
		opacity: 0;
	}
	.modes span {
		display: grid;
		place-items: center;
		min-height: 2.45rem;
		padding-inline: 1.1rem;
		border-radius: 0.6rem;
		font-size: 0.93rem;
		font-weight: 600;
		color: var(--muted);
	}
	.metrics { gap: 0.8rem; flex-wrap: wrap; }
	.saving {
		font-weight: 600;
		font-size: max(0.82rem, 12px);
		color: var(--test);
		background: color-mix(in oklab, var(--test) 9%, transparent);
		padding: 0.25rem 0.6rem;
		border-radius: 0.5rem;
	}
	.result {
		align-items: baseline;
		gap: 0.3rem;
		color: var(--primary-text);
		font-weight: 700;
	}
	.result span {
		font-size: 0.88rem;
		margin-right: 0.25rem;
		color: var(--muted);
		font-weight: 500;
	}
	.result b { font-size: 2.15rem; line-height: 1; }
	.timeline {
		display: grid;
		grid-template-columns: 4.8rem minmax(0, 1fr);
		padding: 1rem 1.25rem 0.6rem 1rem;
		border-radius: 0.85rem;
		background: var(--panel);
	}
	.labels div {
		display: flex;
		flex-direction: column;
		justify-content: center;
		height: 46px;
		line-height: 1.3;
	}
	.labels b, .sliders span { font: 600 max(0.9rem, 13px) var(--mono); }
	.labels span, text {
		font-size: max(0.78rem, 12px);
		color: var(--muted);
		fill: currentColor;
	}
	svg { overflow: visible; }
	.gridline { stroke: var(--edge); }
	rect[data-job] { fill: var(--job); }
	.saved { fill: color-mix(in oklab, var(--test) 9%, transparent); }
	.finish { stroke: var(--test); stroke-dasharray: 4 3; }
	.explanation {
		gap: 0.8rem;
		min-height: 3.2em;
		margin-block: 0.65rem 1rem;
		font-size: 0.9rem;
	}
	.durations {
		border-top: 1px solid var(--edge);
		padding-top: 0.9rem;
	}
	.durations legend {
		float: left;
		width: 100%;
		margin-bottom: 0.75rem;
		font-size: 0.9rem;
		font-weight: 600;
	}
	.sliders {
		clear: both;
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 1.5rem;
	}
	.sliders label {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: center;
		font-size: 0.9rem;
	}
	.sliders b { color: var(--job); }
	input[type="range"] {
		grid-column: 1 / -1;
		width: 100%;
		min-width: 0;
		height: 2.25rem;
		appearance: none;
		cursor: pointer;
		background: linear-gradient(to right, var(--job) var(--fill), var(--edge) var(--fill)) center / 100% 5px no-repeat;
	}
	input::-webkit-slider-thumb {
		appearance: none;
		width: 1.1rem;
		height: 1.1rem;
		background: var(--card-bg);
		border: 3px solid var(--job);
		border-radius: 50%;
	}
	input::-moz-range-thumb {
		width: 0.75rem;
		height: 0.75rem;
		background: var(--card-bg);
		border: 3px solid var(--job);
		border-radius: 50%;
	}
	.modes label:hover span { color: var(--primary-text); }
	.modes input:checked + span {
		color: var(--btn-content);
		background: var(--card-bg);
		box-shadow: 0 1px 4px rgb(0 0 0 / 15%);
	}
	.modes input:focus-visible + span, input[type="range"]:focus-visible {
		outline: 2px solid var(--primary-text);
		outline-offset: 2px;
	}
	@container (max-width: 30rem) {
		.sliders { grid-template-columns: 1fr; gap: 0.1rem; }
		.sliders label { grid-template-columns: 3.5rem minmax(0, 1fr) 3.8rem; gap: 0.45rem; }
		.sliders b { grid-column: 3; grid-row: 1; text-align: end; }
		input[type="range"] { grid-column: 2; grid-row: 1; height: 2.8rem; }
		.metrics { width: 100%; justify-content: space-between; gap: 0.35rem; }
		.modes { width: 100%; }
		.modes span { padding-inline: 0.3rem; }
		.timeline { padding: 0.8rem 1rem 0.5rem 0.7rem; grid-template-columns: 4.2rem minmax(0, 1fr); }
	}
	@media (prefers-reduced-motion: no-preference) {
		rect[data-job] { transition: x 280ms ease, width 160ms ease; }
	}
	@media (pointer: coarse) {
		.modes span, input[type="range"] { min-height: 44px; }
	}
	@media (forced-colors: active) {
		rect[data-job] { fill: CanvasText; }
		.modes input:checked + span { outline: 2px solid Highlight; }
		input[type="range"] { appearance: auto; }
	}
</style>
