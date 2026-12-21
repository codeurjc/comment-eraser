// --commit option: commits the modified files when finished.
// So that the commit contains ONLY the comment removal, before starting it is
// required that nothing is staged and there are no uncommitted changes in the
// project files.

import { execFileSync } from 'node:child_process';

function git(root, args, input) {
  return execFileSync('git', ['--literal-pathspecs', ...args], {
    cwd: root,
    encoding: 'utf8',
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

const succeeds = (root, args) => {
  try {
    git(root, args);
    return true;
  } catch {
    return false;
  }
};

/** Returns null if a commit can be made when finished, or the reason why not. */
export function commitBlocker(root) {
  if (!succeeds(root, ['rev-parse', '--is-inside-work-tree'])) return 'the directory is not inside a git repository';
  if (!succeeds(root, ['diff', '--cached', '--quiet'])) {
    return 'there are staged changes (git add) that are not committed';
  }
  if (!succeeds(root, ['diff', '--quiet', '--', '.'])) return 'there are uncommitted changes in the project';
  return null;
}

/**
 * Stages and commits the modified files that were already tracked by git.
 * New (untracked) files are not added.
 * @returns {{ hash?: string, committed: number, untracked: number }}
 */
export function commitFiles(root, files, message) {
  const tracked = new Set(git(root, ['ls-files', '-z']).split('\0'));
  const toCommit = files.filter((f) => tracked.has(f));
  const untracked = files.length - toCommit.length;
  if (toCommit.length === 0) return { committed: 0, untracked };
  try {
    git(root, ['add', '--pathspec-from-file=-', '--pathspec-file-nul'], toCommit.join('\0'));
    git(root, ['commit', '--quiet', '-m', message]);
  } catch (e) {
    throw new Error((e.stderr || e.message).trim());
  }
  const hash = git(root, ['rev-parse', '--short', 'HEAD']).trim();
  return { hash, committed: toCommit.length, untracked };
}
