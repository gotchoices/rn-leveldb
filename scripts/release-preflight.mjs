#!/usr/bin/env node
/**
 * Release preflight — the confirmation gate in front of `yarn bump && yarn pub`.
 *
 * `yarn pub` publishes to npm, which cannot be undone for a given version number. This script does
 * not run the checks itself; it says what `yarn verify` covers and what it cannot cover (the native
 * build), reports the git state it can read cheaply, and requires a typed confirmation.
 *
 * Bypass for automation: `--yes` (or CI=1). Without a TTY and without a bypass it aborts rather
 * than assuming consent.
 */
import { createInterface } from 'node:readline/promises';
import { stdin, stdout, argv, env, exit } from 'node:process';
import { execFileSync } from 'node:child_process';

const CONFIRM_WORD = 'release';

function gitFacts() {
	const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
	try {
		return {
			ok: true,
			branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
			dirty: git('status', '--porcelain').length > 0,
			ahead: git('rev-list', '--count', '@{upstream}..HEAD'),
			behind: git('rev-list', '--count', 'HEAD..@{upstream}'),
		};
	} catch {
		return { ok: false };
	}
}

function report() {
	const facts = gitFacts();
	stdout.write('\nRelease preflight\n');
	stdout.write('─────────────────\n\n');
	stdout.write('`yarn pub` publishes rn-leveldb to npm. A published version cannot be replaced.\n\n');
	// NOTE: this list mirrors the `verify` script in package.json (`yarn check` is a Yarn 1 built-in, hence the name) and the README's release section.
	// Change them together.
	stdout.write('Run `yarn verify` first if you have not already. It covers:\n');
	stdout.write('  • yarn typescript   tsc --noEmit\n');
	stdout.write('  • yarn lint         eslint\n');
	stdout.write('  • yarn test         jest (the JS fake)\n\n');
	stdout.write('It does NOT compile the C++ binding. If cpp/ changed since the last release, build the\n');
	stdout.write('example app and run its smoke tests (example/src/rnleveldb-smoke-tests.ts) first.\n\n');

	if (facts.ok) {
		stdout.write(`Working tree: ${facts.dirty ? 'DIRTY — uncommitted changes present' : 'clean'}\n`);
		stdout.write(`Branch:       ${facts.branch}\n`);
		if (facts.behind !== '0') stdout.write(`Upstream:     ${facts.behind} commit(s) BEHIND origin\n`);
		else if (facts.ahead !== '0') stdout.write(`Upstream:     ${facts.ahead} commit(s) ahead of origin (bump will push)\n`);
		else stdout.write('Upstream:     in sync\n');
		stdout.write('\n');
	}
	return facts;
}

const bypass = argv.includes('--yes') || argv.includes('-y') || env.CI === '1' || env.CI === 'true';

const facts = report();

if (bypass) {
	stdout.write('Preflight bypassed (--yes / CI). Proceeding.\n\n');
	exit(0);
}

if (!stdin.isTTY) {
	stdout.write('No interactive terminal available, and no --yes flag. Aborting rather than\n');
	stdout.write('assuming consent to publish. Re-run with `--yes` if this is intentional.\n\n');
	exit(1);
}

const rl = createInterface({ input: stdin, output: stdout });
try {
	if (facts.ok && facts.dirty) {
		stdout.write('The working tree is dirty. Commit or stash first: what is published comes from the\n');
		stdout.write('working tree, not from the tagged commit.\n\n');
	}
	const answer = await rl.question(`Type "${CONFIRM_WORD}" to bump, tag, push, and publish: `);
	if (answer.trim().toLowerCase() !== CONFIRM_WORD) {
		stdout.write('\nAborted. Nothing was bumped or published.\n\n');
		exit(1);
	}
	stdout.write('\n');
} finally {
	rl.close();
}
