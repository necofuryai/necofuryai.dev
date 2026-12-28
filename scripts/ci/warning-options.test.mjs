import assert from "node:assert/strict";
import { test } from "node:test";
import { githubEnvIssues } from "./github-env.mjs";
import {
	checkCommands,
	commandIssue,
	environmentIssue,
	scriptTarget,
	settingIssue,
	unknownWord,
	warningEnvironmentKeys,
} from "./warning-options.mjs";

function issues(source, resolve) {
	const results = [];
	checkCommands(
		source,
		(offset, message) => results.push({ offset, message }),
		resolve,
	);
	return results;
}

function rejects(scripts) {
	for (const script of scripts) assert.equal(issues(script).length, 1, script);
}

test("only warning settings require a known value; diagnostics omit values", () => {
	for (const key of warningEnvironmentKeys) {
		for (const input of [
			"$PRIVATE",
			`"\${{ env.PRIVATE }}"`,
			"$(get-private)",
			"`get-private`",
		]) {
			const message = settingIssue(key, input);
			assert.ok(message?.includes(key));
			assert.doesNotMatch(message, /private/i);
			assert.equal(settingIssue("OTHER", input), undefined);
			assert.equal(environmentIssue(key, input), undefined);
		}
		rejects([`${key}="$PRIVATE"`, `export ${key}=$(get-private)`]);
	}
	assert.equal(commandIssue(["node", "$literal", "--no-warnings"]), undefined);
	assert.match(commandIssue(["node", "--no-warnings"]), /Node\.js/);
});

test("propagates assignments and quoted fragments to the use site", () => {
	const source = `prefix=--no; flag="\${prefix}-warn"ings; node "$flag" app.mjs`;
	const found = issues(source);
	assert.equal(found.length, 1);
	assert.equal(found[0].offset, source.indexOf("node"));
	assert.match(found[0].message, /Node\.js/);
	rejects([
		"flag=--no; flag+='-deprecation'; export NODE_OPTIONS=$flag",
		`prefix=--no; env "NODE_OPTIONS=\${prefix}-warnings" node app.mjs`,
		`export level=err; wrangler dev --log-level="\${level}or"`,
		'flag="--logLevel silent"; pnpm exec vite build $flag',
		'opts="--trace-warnings --no-warnings"; node $opts app.mjs',
		'disabled=1; export "NODE_NO_WARNINGS=$disabled"',
		"level=error; ( level=warn ); vite --logLevel $level",
		"level=silent; level=warn echo sample; vite --logLevel $level",
		"level=warn; if check; then level=error; fi; vite --logLevel $level",
		"level=error; if check; then level=warn; else vite --logLevel $level; fi",
	]);
});

test("bounds repeated expansions without trusting an oversized value", () => {
	const source = `value=word; ${'value="$value$value"; '.repeat(80)}`;
	assert.deepEqual(issues(`${source}echo "$value"`), []);
	rejects([`${source}export NODE_OPTIONS="$value"`]);
});

test("expands literal arrays and preserves empty quoted arguments", () => {
	rejects([
		`flags=(-ignore "label"); "$RUNNER_TEMP/actionlint" "\${flags[@]}"`,
		`flags=(-shellcheck ""); actionlint "\${flags[@]}"`,
		`flags=(--site dist); flags+=(--silent); pagefind "\${flags[@]}"`,
		`flags=(--trace-warnings --no-warnings); node "\${flags[1]}" app.mjs`,
		`declare -a flags=(--log-level "$level"); wrangler dev "\${flags[@]}"`,
	]);
	assert.deepEqual(
		issues(`flags=(--site "$dir" --quiet); pagefind "\${flags[@]}"`),
		[],
	);
	assert.deepEqual(issues(`args=(); node "\${args[@]}" app.mjs "$@"`), []);
	assert.deepEqual(
		issues(
			`flags=(--log-level error); flags[1]=warn; wrangler dev "\${flags[@]}"`,
		),
		[],
	);
});

test("unresolved options cannot hide a warning suppression on known tools", () => {
	rejects([
		'node "$opts" app.mjs',
		`node --no-"\${kind}" app.mjs`,
		'pagefind --site dist "$flags"',
		'pnpm exec vite --logLevel "$level"',
		`vite --log-level="\${level:-warn}"`,
		'wrangler dev --log-level="$(get-level)"',
		'astro check --minimumSeverity "$severity"',
		'actionlint -shellcheck "$path"',
		`actionlint "\${options[@]}"`,
		'pnpm --config.node-options="$opts" run build',
		'env NODE_OPTIONS="$opts" node app.mjs',
		"opts=$(get-flags); node $opts app.mjs",
		"pnpm run build --silent",
		'flag=--silent; pnpm build "$flag"',
		'pnpm check --minimumFailingSeverity "$level"',
		"node scripts/ci/run-checked-tool.mjs pagefind --silent",
		"node scripts/ci/run-checked-tool.mjs actionlint -ignore example",
	]);
});

test("checks formatted GITHUB_ENV writes only, including resolved keys and redirects", () => {
	rejects([
		'flag=1; echo "NODE_NO_WARNINGS=$flag" >> "$GITHUB_ENV"',
		'out="$GITHUB_ENV"; printf "NODE_NO_WARNINGS=%s\\n" 1 >> "$out"',
		`printf '%s=%s\\n' NODE_NO_WARNINGS 1 >> \${GITHUB_ENV}`,
		"printf '%s\\n' 'OTHER=1' 'NODE_NO_WARNINGS=1' >> $GITHUB_ENV",
		"printf 'NODE_NO_WARNINGS=1\\n' >> $GITHUB_ENV",
		"{ printf 'NODE_NO_WARNINGS=%d\\n' 01; } >> $GITHUB_ENV",
		'printf "WRANGLER_LOG=%s\\n" "$level" >> "$GITHUB_ENV"',
		'key=NODE_OPTIONS; echo "$key=--no-warnings" >> "$GITHUB_ENV"',
	]);
	assert.deepEqual(
		issues(
			[
				"printf 'NODE_NO_WARNINGS=%s\\n' 0 >> $GITHUB_ENV",
				"printf 'NODE_NO_WARNINGS=%s\\n' 1 >> $GITHUB_OUTPUT",
				'echo "OTHER=$data" >> "$GITHUB_ENV"',
				'{ echo "NODE_NO_WARNINGS=1" > output; } >> "$GITHUB_ENV"',
				"echo 'NODE_NO_WARNINGS=1'",
			].join("\n"),
		),
		[],
	);
});

test("parses GitHub file commands as records and attributes multiline settings to their headers", () => {
	const records = [
		"TEXT=sample <<END",
		"EXAMPLE<<delimiter=1",
		"NODE_NO_WARNINGS=1",
		"delimiter=1",
		"NODE_OPTIONS<<END",
		"--trace-warnings",
		"--no-warnings",
		"END",
		"PAGEFIND_SILENT=true",
		"OTHER=NODE_NO_WARNINGS=1",
		"WRANGLER_LOG<<END",
		"warn",
		"END",
		"NODE_NO_WARNINGS<<END",
		"1",
		"END",
	];
	for (const newline of ["\n", "\r\n"]) {
		const found = [...githubEnvIssues(records.join(newline))];
		assert.deepEqual(
			found.map(({ line }) => line),
			[5, 9, 14],
		);
		for (const [i, key] of [
			"NODE_OPTIONS",
			"PAGEFIND",
			"NODE_NO_WARNINGS",
		].entries())
			assert.match(found[i].message, new RegExp(key));
	}
});

test("follows record boundaries across shell writes, pipes, groups, and tee", () => {
	rejects([
		'echo "NODE_NO_WARNINGS=1" | tee -a "$GITHUB_ENV" >/dev/null',
		'out=$GITHUB_ENV; printf "%s\\n" "NODE_NO_WARNINGS<<E" 1 E | tee --append "$out"',
		'{ echo "NODE_NO_WARNINGS<<END"; echo 1; echo END; } >> "$GITHUB_ENV"',
		'echo "NODE_NO_WARNINGS<<END" >> "$GITHUB_ENV"; echo 1 >> "$GITHUB_ENV"; echo END >> "$GITHUB_ENV"',
		'printf "NODE_NO_WARNINGS=" >> "$GITHUB_ENV"; printf 1 >> "$GITHUB_ENV"',
		'{ printf "%s" NODE_NO_; echo -n WARNINGS=; echo 1; } | tee -a "$GITHUB_ENV"',
		'printf "NODE_NO_WARNINGS<<E\\r\\n1\\r\\nE\\r\\n" >> "$GITHUB_ENV"',
		'echo -e "NODE_OPTIONS<<E\\n--no-deprecation\\nE" >> "$GITHUB_ENV"',
		"cat <<'EOF' | tee -a \"$GITHUB_ENV\"\nNODE_NO_WARNINGS<<END\n1\nEND\nEOF",
		"tee -a \"$GITHUB_ENV\" <<'EOF'\nNODE_NO_WARNINGS=1\nEOF",
		'write() { printf "%s\\n" "$@"; }; write "NODE_NO_WARNINGS<<E" 1 E >> "$GITHUB_ENV"',
	]);
	for (const script of [
		'echo "NODE_NO_WARNINGS=1" | tee -a "$GITHUB_OUTPUT"',
		'echo "OTHER=NODE_NO_WARNINGS=1" | tee "$GITHUB_ENV"',
		'printf "%s\\n" "OTHER<<E" "NODE_NO_WARNINGS=1" E >> "$GITHUB_ENV"',
		'{ echo "OTHER<<END"; echo NODE_NO_WARNINGS=1; echo END; } >> "$GITHUB_ENV"',
		'echo "OTHER<<END" >> "$GITHUB_ENV"; echo NODE_NO_WARNINGS=1 >> "$GITHUB_ENV"; echo END >> "$GITHUB_ENV"',
		'printf "NODE_NO_WARNINGS=1" >> "$GITHUB_ENV"; echo 0 >> "$GITHUB_ENV"',
		'while check; do echo "OTHER=value" >> "$GITHUB_ENV"; done',
		'echo "NODE_NO_WARNINGS=1" >out | tee -a "$GITHUB_ENV"',
		'{ echo "NODE_NO_WARNINGS=1" >&2; } >> "$GITHUB_ENV"',
		'echo "NODE_NO_WARNINGS=1" | cat <input >> "$GITHUB_ENV"',
		"cat <<'EOF' | tee -a \"$GITHUB_ENV\"\nOTHER<<END\nNODE_NO_WARNINGS=1\nEND\nEOF",
		"cat <<'EOF' >> \"$GITHUB_OUTPUT\"\nNODE_NO_WARNINGS<<END\n1\nEND\nEOF",
	])
		assert.deepEqual(issues(script), [], script);
});

test("resolves masked Actions expressions inside shell quotes without executing substitutions", () => {
	const resolve = (text) =>
		text.replaceAll("__LEVEL__", "warn").replaceAll("__UNKNOWN__", unknownWord);
	assert.deepEqual(
		issues("level='__LEVEL__'; vite --logLevel=$level", resolve),
		[],
	);
	assert.equal(issues("export NODE_OPTIONS='__UNKNOWN__'", resolve).length, 1);
	assert.equal(issues("node '__UNKNOWN__' app.mjs", resolve).length, 1);
	assert.equal(
		issues("node '__FLAG__' app.mjs", (text) =>
			text.replace("__FLAG__", "--no-warnings"),
		).length,
		1,
	);
	assert.equal(
		issues("node __FLAGS__ app.mjs", (text) =>
			text.replace("__FLAGS__", "--trace-warnings --no-deprecation"),
		).length,
		1,
	);
});

test("allows paths, data options, application arguments and literal examples", () => {
	const source = [
		'script=scripts/diff-cloudflare-skills.mjs; report=$(node "$script" 2>&1) || rc=$?',
		'node "$RUNNER_TEMP/app.mjs" "$opts"',
		"node -e 'console.log(process.argv[1])' \"$EXECUTION_FILE\"",
		'node --test-name-pattern "$pattern" --test',
		'node --import "$module" app.mjs "$opts" --no-warnings',
		'node -- "$entry" "$args"',
		'node - "$data"',
		`node app.mjs "\${flags[@]}"`,
		'pagefind --site "$dir" --quiet',
		"pnpm run build --quiet",
		"pnpm check --minimumFailingSeverity warning",
		'vite build --mode "$mode" --logLevel info',
		'export "level=warn"; vite --logLevel "$level"',
		'wrangler dev --port "$port" --log-level warn',
		'"$RUNNER_TEMP/actionlint" -shellcheck "$RUNNER_TEMP/shellcheck"',
		'curl --silent "$url"',
		"export OTHER=$(get-value)",
		"echo 'vite --logLevel $unknown'",
		"cat <<'EXAMPLE'",
		"NODE_OPTIONS=$opts node --no-warnings",
		"EXAMPLE",
	].join("\n");
	assert.deepEqual(issues(source), []);
});

test("keeps command names, options and safe alternatives on their own paths", () => {
	for (const script of [
		'if a; then level=info; elif b; then level=warn; else level=info; fi; vite --logLevel "$level"',
		'case "$mode" in a|b) level=warn;; *) level=info;; esac; vite --logLevel "$level"',
		'if check; then tool=node; flag=--trace-warnings; else tool=echo; flag=--no-warnings; fi; "$tool" "$flag"',
		'case "$mode" in a) tool=echo; flag=--no-warnings;; *) tool=node; flag=app.js;; esac; "$tool" "$flag"',
		'level=info; check && level=warn; vite --logLevel "$level"',
	])
		assert.deepEqual(issues(script), [], script);
	rejects([
		'if a; then level=info; elif b; then level=error; else level=warn; fi; vite --logLevel "$level"',
		'level=error; case "$mode" in a) level=warn;; esac; vite --logLevel "$level"',
		'case "$mode" in a) level=silent;; *) level=info;; esac; vite --logLevel "$level"',
		'tool=echo; if check; then tool=node; fi; "$tool" --no-warnings',
		'if check; then tool=echo; else tool=node; fi; "$tool" --no-warnings',
		'case "$mode" in a) tool=node;; *) tool=echo;; esac; "$tool" --no-warnings',
		'tool=echo; check || tool=node; "$tool" --no-warnings',
	]);
});

test("checks simple loop iterations, function calls and unused declarations", () => {
	rejects([
		'for tool in echo node; do "$tool" --no-warnings; done',
		`levels=(info silent); for level in "\${levels[@]}"; do vite --logLevel "$level"; done`,
		'level=warn; while check; do level=error; done; vite --logLevel "$level"',
		'tool=echo; until check; do tool=node; done; "$tool" --no-warnings',
		'tool=echo; while check; do "$tool" --no-warnings; tool=node; done',
		'tool=echo; for step in "$@"; do "$tool" --no-warnings; tool=node; done',
		'level=warn; f() { level=error; }; if check; then f; fi; vite --logLevel "$level"',
		'f() { level="$1"; }; f silent; vite --logLevel "$level"',
		'level=error; f() { local level=info; }; f; vite --logLevel "$level"',
		'level=error; f() { local "level=info"; }; f; vite --logLevel "$level"',
		"f() { node --no-warnings; }",
		"f() { node --no-warnings; }; f; f",
		'echo "$(node --no-warnings)"',
	]);
	for (const script of [
		'for level in info warn; do vite --logLevel "$level"; done',
		'level=info; while check; do level=warn; done; vite --logLevel "$level"',
		'level=warn; f() { local level=error; }; f; vite --logLevel "$level"',
		'level=info; f() { level=error; }; vite --logLevel "$level"',
		'f() { vite --logLevel "$1"; }; f warn; f info',
		'f() { node "$@"; }; f --trace-warnings',
	])
		assert.deepEqual(issues(script), [], script);
});

test("checks nested shell scripts and cat heredocs only at executable or environment sinks", () => {
	const source = [
		"echo '日本語'",
		"bash -ec 'echo start",
		"node --no-warnings'",
		'cat <<SETTINGS >> "$GITHUB_ENV"',
		"OTHER=例$variable",
		"NODE_NO_WARNINGS=1",
		"SETTINGS",
	].join("\n");
	assert.deepEqual(
		issues(source).map(({ offset }) => offset),
		["node --", "NODE_NO"].map((text) =>
			Buffer.byteLength(source.slice(0, source.indexOf(text))),
		),
	);
	rejects([
		'sh -c "vite --logLevel error"',
		"env OTHER=1 bash -c 'node --no-warnings'",
		`/bin/bash -c 'sh -c "pagefind --silent"'`,
		`bash -c 'echo NODE_NO_WARNINGS=1' >> "$GITHUB_ENV"`,
		"cat >>$GITHUB_ENV <<-EOF\n\tNODE_OPTIONS=--no-deprecation\n\tEOF",
		"level=error; cat <<EOF >>$GITHUB_ENV\nWRANGLER_LOG=$level\nEOF",
	]);
	for (const script of [
		"echo 'bash -c \"node --no-warnings\"'",
		"bash app.sh -c 'node --no-warnings'",
		`bash -c 'vite --logLevel "$1"' _ warn`,
		"cat <<'EOF' >>$GITHUB_OUTPUT\nNODE_NO_WARNINGS=1\nEOF",
		"cat <<'EOF' >>$GITHUB_ENV\nOTHER=node --no-warnings\nEOF",
		"cat <<'EOF'\nnode --no-warnings\nEOF",
	])
		assert.deepEqual(issues(script), [], script);
});

test("reports literal inline Node programs and stdin with byte offsets, excluding data", () => {
	const script = [
		"echo 日本語",
		`node -e 'console.log("例")'`,
		'node --eval "run()"',
		"node --eval='call()'",
		"pnpm exec node -e 'build()'",
		"node --input-type=module - input <<'JS'",
		"const pattern = /\\b/;",
		"JS",
		'node -e "$runtime"',
		"node app.js -e 'example()'",
		"node app.js <<'JS'",
		"example()",
		"JS",
	].join("\n");
	const programs = [];
	checkCommands(script, assert.fail, undefined, {
		onNodeScript: (code, start) => programs.push({ code, start }),
	});
	assert.deepEqual(
		programs,
		[
			'console.log("例")',
			"run()",
			"call()",
			"build()",
			"const pattern = /\\b/;\n",
		].map((code) => ({
			code,
			start: Buffer.byteLength(script.slice(0, script.indexOf(code))),
		})),
	);
	const alternatives = [];
	checkCommands(
		'if check; then code=a; else code=b; fi; node -e "$code"',
		assert.fail,
		undefined,
		{ onNodeScript: (code) => alternatives.push(code) },
	);
	assert.deepEqual(alternatives, ["a", "b"]);
});

test("follows generated shell scripts only when the selected path is executed", () => {
	rejects([
		"printf 'node --no-warnings' | sh",
		"echo 'node --no-warnings' | cat | /bin/bash -s",
		"echo 'node --no-warnings' | sh /dev/stdin",
		"echo 'node --no-warnings' | sh -c 'cat | sh'",
		"echo 'node --no-warnings' | { cat < data; sh; }",
		"echo 'node --no-warnings' | { if check; then cat; fi; sh; }",
		"echo 'vite --logLevel \"$1\"' | bash -es -- error",
		"cat <<'EOF' | sh\nnode --no-warnings\nEOF",
		"echo 'node --no-warnings' > build.sh; bash ./build.sh",
		"echo 'node --no-warnings' | tee build.sh >/dev/null; ./build.sh",
		"echo 'node --no-warnings' > build.sh; sh < build.sh",
		"echo 'node --no-warnings' > build.sh; . ./build.sh",
		"echo 'node --no-warnings' > build.sh; sh -c 'sh build.sh'",
		"echo 'node --no-warnings' > build.sh; cat build.sh | sh",
		"f() { echo 'node --no-warnings' > \"$1\"; }; f build.sh; sh build.sh",
		"if check; then echo 'node --no-warnings' > build.sh; else echo ok > build.sh; fi; sh build.sh",
		"cat > build.sh <<'EOF'\nvite --logLevel \"$1\"\nEOF\nbash -- build.sh error",
		"printf 'node --no-' > build; printf 'warnings' >> build; sh build",
		'bash -c "node --no-warnings $file"',
	]);
	for (const script of [
		"echo 'node --no-warnings' | cat",
		"echo 'node --no-warnings' | { cat; sh; }",
		"echo 'node --no-warnings' | sh -c 'cat; sh'",
		"echo 'vite --logLevel \"$1\"' | bash -es -- warn",
		"echo 'node --no-warnings' | sh -c 'echo ok'",
		"echo 'node --no-warnings' | sh other.sh",
		"echo 'node --no-warnings' > build.sh; sh -n build.sh",
		"echo 'node --no-warnings' > build.sh; bash other.sh build.sh",
		"echo 'node --no-warnings' > build.sh; echo 'echo ok' > build.sh; bash build.sh",
		"echo 'node --no-warnings' > build.sh; cat build.sh",
		"if check; then echo 'node --no-warnings' > build.sh; else sh build.sh; fi",
		"if check; then echo 'node --no-warnings' > build.sh; file=other.sh; else file=build.sh; fi; bash \"$file\"",
		"cat > build.sh <<'EOF'\nvite --logLevel \"$1\"\nEOF\nbash build.sh warn",
	])
		assert.deepEqual(issues(script), [], script);
});

test("finds generated Node programs at interpreter inputs with original UTF-8 locations", () => {
	const code = "process.env.NODE_NO_WARNINGS=1";
	for (const source of [
		`node -p '${code}'`,
		`node --print='${code}'`,
		`pnpm --config.verify-deps-before-run=error exec node -p '${code}'`,
		`env -i node --print '${code}'`,
		`echo '${code}' | node`,
		`printf '%s' '${code}' | node --input-type=module -`,
		`printf 'console.log(1);\\n${code}' | node`,
		`cat <<'EOF' | node\n${code}\nEOF`,
		`echo '${code}' > gen.mjs; node --import ./other.mjs ./gen.mjs`,
		`echo '${code}' > gen.mjs; node --import ./gen.mjs app.mjs`,
		`echo '${code}' > gen.cjs; node --require=./gen.cjs app.mjs`,
		`echo '${code}' > gen.cjs; node -r ./gen.cjs app.mjs`,
		`echo '${code}' > "$RUNNER_TEMP/gen.mjs"; node "$RUNNER_TEMP/gen.mjs"`,
		`printf '%s' '${code}' > gen.mjs; node -- gen.mjs`,
		`cat > gen.mjs <<'EOF'\n${code}\nEOF\nnode gen.mjs`,
		`{ echo 'console.log(1);'; echo '${code}'; } > gen.mjs; node gen.mjs`,
		`echo 'console.log(1);' > gen.mjs; echo '${code}' >> gen.mjs; node gen.mjs`,
	]) {
		const script = `echo 日本語\n${source}`;
		const calls = [];
		checkCommands(script, assert.fail, undefined, {
			onNodeScript(program, start, locate) {
				assert.equal(start, locate(0));
				assert.ok(program.includes(code), source);
				calls.push(
					locate(Buffer.byteLength(program.slice(0, program.indexOf(code)))),
				);
			},
		});
		assert.deepEqual(
			calls,
			[Buffer.byteLength(script.slice(0, script.indexOf(code)))],
			source,
		);
	}
});

test("leaves data and unrelated Node entry points unparsed", () => {
	for (const source of [
		"cat <<'EXAMPLE'\nprocess.env.NODE_NO_WARNINGS=1\nEXAMPLE",
		"echo 'process.env.NODE_NO_WARNINGS=1' > snippet.mjs",
		"echo 'process.env.NODE_NO_WARNINGS=1' > snippet.mjs; node tool.mjs snippet.mjs",
		"echo 'process.env.NODE_NO_WARNINGS=1' > snippet.mjs; node tool.mjs --import ./snippet.mjs",
		"echo 'process.env.NODE_NO_WARNINGS=1' > snippet.mjs; node --check snippet.mjs",
		'echo \'process.env.NODE_NO_WARNINGS=1\' > "$RUNNER_TEMP/a.mjs"; node "$OTHER/a.mjs"',
		"echo 'process.env.NODE_NO_WARNINGS=1' | node app.js",
		"echo 'process.env.NODE_NO_WARNINGS=1' | { cat; node; }",
		"echo 'process.env.NODE_NO_WARNINGS=1' | tee -a \"$GITHUB_OUTPUT\"",
		"node app.js --print 'process.env.NODE_NO_WARNINGS=1'",
		"node --import module app.js -p 'process.env.NODE_NO_WARNINGS=1'",
	])
		checkCommands(source, assert.fail, undefined, {
			onNodeScript: assert.fail,
		});
	assert.deepEqual(
		scriptTarget(["env", "OTHER=1", "/bin/bash", "-e", "./task", "arg"]),
		{
			command: "bash",
			path: "./task",
			args: ["arg"],
		},
	);
});

test("visits Node preloads at the executable's location and leaves application arguments alone", () => {
	const program = "process.env.NODE_NO_WARNINGS=1";
	const url = `data:text/javascript,${encodeURIComponent(program)}`;
	const script = `echo 確認\nnode --import ${url} -r ./pre.cjs app.js --import ${url}`;
	const offset = Buffer.byteLength("echo 確認\n");
	const programs = [];
	const preloads = [];
	checkCommands(script, assert.fail, undefined, {
		onNodeScript: (code) => programs.push(code),
		onLaunch(argv, start) {
			if (argv.length === 2 && argv[0] === "node")
				preloads.push([argv[1], start]);
		},
	});
	assert.deepEqual(programs, [program]);
	assert.deepEqual(preloads, [["./pre.cjs", offset]]);
});

test("limits generated input at execution or configuration checks without rejecting large examples", () => {
	const data = "private".repeat(5000);
	const script = `cat > notes.md <<'END'\n${data}\nEND`;
	assert.deepEqual(issues(script), []);
	assert.deepEqual(issues(`cat <<'END' | cat\n${data}\nEND`), []);
	const writes = [];
	checkCommands(script, assert.fail, undefined, {
		checkWrite(path, content, tooLarge) {
			writes.push({ path, content, tooLarge });
		},
	});
	assert.deepEqual(writes, [{ path: "notes.md", content: "", tooLarge: true }]);
	for (const consumer of [
		"node notes.md",
		"sh notes.md",
		"node --import ./notes.md app.mjs",
		'cat notes.md >> "$GITHUB_ENV"',
	]) {
		const found = issues(`${script}\n${consumer}`);
		assert.equal(found.length, 1);
		assert.match(found[0].message, /Simplify shell control flow/);
		assert.doesNotMatch(found[0].message, /private/);
	}
});

test("stops at bounded control-flow limits without printing script data", () => {
	for (const script of [
		"f() { f; }; f",
		`for x in ${"private ".repeat(100)}; do echo "$x"; done`,
		Array.from(
			{ length: 9 },
			(_, i) => `if check; then var${i}=private; fi`,
		).join("\n"),
		`${"( ".repeat(40)}echo private ${")".repeat(40)}`,
	]) {
		const found = issues(script);
		assert.equal(found.length, 1);
		assert.match(found[0].message, /Simplify shell control flow/);
		assert.doesNotMatch(found[0].message, /private/);
	}
});
