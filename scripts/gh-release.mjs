#!/usr/bin/env node
/**
 * Creates the GitHub release for the version in package.json — the last step of `yarn release`.
 *
 * Release notes source:
 *   - If an untracked `.release-notes.pending.md` exists at the repo root and is non-empty, its
 *     contents become the release body, and the file is deleted on success (the GitHub release is
 *     then the canonical copy).
 *   - Otherwise GitHub's auto-generated notes (`--generate-notes`).
 *
 * `--verify-tag` makes it fail rather than create a tag if `yarn bump` did not push `v<version>`.
 * `--dry-run` prints what it would do and changes nothing.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { argv, exit, stdout } from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const tag = `v${version}`;
const pendingPath = join(ROOT, '.release-notes.pending.md');
const usePending = existsSync(pendingPath) && readFileSync(pendingPath, 'utf8').trim().length > 0;

const args = ['release', 'create', tag, '--title', tag, '--verify-tag'];
args.push(...(usePending ? ['--notes-file', pendingPath] : ['--generate-notes']));

stdout.write(usePending
	? `Creating release ${tag} from .release-notes.pending.md\n`
	: `Creating release ${tag} with auto-generated notes (no .release-notes.pending.md)\n`);

if (argv.includes('--dry-run')) {
	stdout.write(`(dry run) gh ${args.join(' ')}\n`);
	exit(0);
}

try {
	execFileSync('gh', args, { cwd: ROOT, stdio: 'inherit' });
} catch (error) {
	stdout.write(`Failed to create GitHub release ${tag}: ${error.message}\n`);
	stdout.write('npm publish succeeded; re-run `yarn gh-release` once the problem is fixed.\n');
	exit(1);
}

if (usePending) {
	rmSync(pendingPath);
	stdout.write('Consumed .release-notes.pending.md (the GitHub release now holds the notes).\n');
}
