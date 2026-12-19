export const frameText = {
	ja: { reset: "リセット" },
	en: { reset: "Reset" },
};

export const diagramText = {
	ja: {
		"pipeline-timeline": {
			title: "GitHub Actions の実行時間",
			summary:
				"Build が2分、Test が3分、Lint が1分なら、直列実行で6分かかります。Test は Build の完了を待ち、Lint を Build と同時に始めると、全体は5分で終わります。",
		},
	},
	en: {
		"pipeline-timeline": {
			title: "GitHub Actions run time",
			summary:
				"With a 2-minute build, 3 minutes of tests and 1 minute of linting, the jobs take 6 minutes in sequence. Starting Lint alongside Build while Test waits for Build cuts the total to 5 minutes.",
		},
	},
} as const;

export const pipelineText = {
	ja: {
		mode: "実行方式",
		hint: "実行方式を切り替えたり、各ジョブの時間を変えたりして比べてみましょう。",
		serial: "直列実行",
		parallel: "並列実行",
		elapsed: "所要時間",
		unit: "分",
		minutes: (value: number) => `${value}分`,
		range: (start: number, end: number) => `${start}〜${end}分`,
		saving: (value: number) => `直列より${value}分短縮`,
		sequence:
			"Build、Test、Lint の順に、前のジョブが終わってから次のジョブが始まります。",
		concurrent:
			"Build と Lint を同時に開始します。Test は Build の完了を待ちます。",
		lateLint:
			"Build と Test が終わっても、並行して走る Lint が終わるまで実行は続きます。",
		tie: "Build の後に実行した Test と、最初に開始した Lint が同時に終わります。",
		durations: "ジョブごとの実行時間",
		caption:
			"ランナーを2台使える場合の試算です。キューでの待ち時間と起動時間は含みません。",
	},
	en: {
		mode: "Execution mode",
		hint: "Switch modes and adjust each job’s duration to compare run times.",
		serial: "Sequential",
		parallel: "Parallel",
		elapsed: "Elapsed",
		unit: "min",
		minutes: (value: number) => `${value} min`,
		range: (start: number, end: number) => `${start}–${end} min`,
		saving: (value: number) => `${value} min saved`,
		sequence:
			"Build, Test and Lint run in order. Each job waits for the previous one to finish.",
		concurrent:
			"Build and Lint start together. Test waits for Build to finish.",
		lateLint:
			"Lint runs alongside Build and Test. It finishes last, so it determines the run time.",
		tie: "Test starts after Build and finishes at the same time as Lint.",
		durations: "Job durations",
		caption:
			"Assumes two available runners. Queue and startup times are excluded.",
	},
};
