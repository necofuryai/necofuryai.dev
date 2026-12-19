export const jobs = ["Build", "Test", "Lint"] as const;
export type Job = (typeof jobs)[number];
export type Durations = Record<Job, number>;
export type Mode = "serial" | "parallel";

export const defaults: Readonly<Durations> = { Build: 2, Test: 3, Lint: 1 };
export const minMinutes = 1;
export const maxMinutes = 10;

// Two runners are available. Test always needs Build. Only Lint's dependency
// changes: in serial mode it needs Test, in parallel mode it starts at zero.
export function schedule(durations: Durations, mode: Mode) {
	for (const job of jobs) {
		const minutes = durations[job];
		if (
			!Number.isInteger(minutes) ||
			minutes < minMinutes ||
			minutes > maxMinutes
		) {
			throw new RangeError(`Invalid duration for ${job}: ${minutes}`);
		}
	}
	const testEnd = durations.Build + durations.Test;
	const serial = testEnd + durations.Lint;
	const parallel = Math.max(testEnd, durations.Lint);
	const parallelFinish =
		testEnd === durations.Lint
			? "both"
			: testEnd > durations.Lint
				? "Test"
				: "Lint";
	const starts = {
		Build: 0,
		Test: durations.Build,
		Lint: mode === "parallel" ? 0 : testEnd,
	};
	const rows = jobs.map((job) => ({
		job,
		start: starts[job],
		end: starts[job] + durations[job],
		duration: durations[job],
	}));
	return {
		rows,
		serial,
		parallel,
		parallelFinish,
		total: mode === "parallel" ? parallel : serial,
		saved: serial - parallel,
	};
}
