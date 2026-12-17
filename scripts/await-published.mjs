#!/usr/bin/env node
/**
 * Post-publish wait — the step of `yarn release` between `yarn pub` and `yarn gh-release`, and
 * runnable on its own as `yarn await-published`.
 *
 * `npm publish` returns once the registry accepts the package, but npm starts serving it later, and
 * the tarball can 404 for a while after `npm view` already lists the version. A host app upgrading
 * inside that gap gets the old version or a failed install. So the release waits here until npm
 * lists rn-leveldb at the version in package.json *and* serves its tarball; the GitHub release (the
 * signal that a release is out) is created only after that.
 *
 * Single-package port of optimystic's / quereus's `scripts/await-published.mjs`. No dependencies.
 * Timeout: RN_LEVELDB_PUBLISH_WAIT_SECONDS (default 600).
 */
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { env, exit, platform, stderr, stdout } from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TIMEOUT_ENV = 'RN_LEVELDB_PUBLISH_WAIT_SECONDS';
const DEFAULT_TIMEOUT_S = 600;
const INTERVAL_MS = 5_000;
const PROBE_TIMEOUT_MS = 60_000;
const HEARTBEAT_MS = 30_000;

const execFileAsync = promisify(execFile);

function timeoutMs() {
	const raw = env[TIMEOUT_ENV];
	if (raw === undefined || raw === '') return DEFAULT_TIMEOUT_S * 1000;
	const value = Number(raw);
	if (!Number.isFinite(value) || value <= 0) {
		throw new Error(`${TIMEOUT_ENV} must be a positive number of seconds, not ${JSON.stringify(raw)}`);
	}
	return value * 1000;
}

/** @returns {Promise<{ visible: boolean, reason?: string }>} */
async function probe(spec) {
	let out;
	try {
		// `npm` is a .cmd shim on win32, which only a shell resolves; the spec has no shell characters.
		({ stdout: out } = await execFileAsync('npm', ['view', spec, 'dist.tarball', '--json', '--prefer-online'], {
			cwd: ROOT,
			encoding: 'utf8',
			timeout: PROBE_TIMEOUT_MS,
			windowsHide: true,
			shell: platform === 'win32',
		}));
	} catch (err) {
		if (err.killed) return { visible: false, reason: `npm view did not answer within ${PROBE_TIMEOUT_MS / 1000} s` };
		return { visible: false, reason: 'not listed by npm yet' };
	}
	let tarball;
	try {
		tarball = JSON.parse(out.trim() || 'null');
	} catch {
		return { visible: false, reason: 'npm view gave unreadable output' };
	}
	if (typeof tarball !== 'string') return { visible: false, reason: 'not listed by npm yet' };
	try {
		const response = await fetch(tarball, {
			method: 'HEAD',
			headers: { 'cache-control': 'no-cache' },
			signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
		});
		return response.ok
			? { visible: true }
			: { visible: false, reason: `listed, but tarball answers ${response.status}` };
	} catch (err) {
		return { visible: false, reason: `could not reach ${tarball}: ${err.message}` };
	}
}

async function main() {
	const { name, version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
	const spec = `${name}@${version}`;
	const deadline = timeoutMs();
	const start = Date.now();
	stdout.write(`await-published: waiting up to ${deadline / 1000} s for ${spec}\n`);
	let lastReason;
	let lastAt = -Infinity;
	for (;;) {
		const result = await probe(spec);
		const elapsed = Date.now() - start;
		if (result.visible) {
			stdout.write(`await-published: npm serves ${spec} (after ${Math.round(elapsed / 1000)} s)\n`);
			return;
		}
		if (elapsed >= deadline) {
			stderr.write(`await-published: gave up after ${deadline / 1000} s; ${spec}: ${result.reason}\n`);
			stderr.write('npm publish succeeded, but the release is NOT finished. Re-run `yarn await-published`, then `yarn gh-release`.\n');
			exit(1);
		}
		if (result.reason !== lastReason || elapsed - lastAt >= HEARTBEAT_MS) {
			stdout.write(`  waiting (${Math.round(elapsed / 1000)} s): ${result.reason}\n`);
			lastReason = result.reason;
			lastAt = elapsed;
		}
		await sleep(INTERVAL_MS);
	}
}

try {
	await main();
} catch (err) {
	stderr.write(`await-published: ${err instanceof Error ? err.message : String(err)}\n`);
	exit(1);
}
