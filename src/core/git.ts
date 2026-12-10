/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { spawnSync } from 'node:child_process';

function git(root: string, args: string[]): string | null {
  const result = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (result.error || result.status !== 0) return null;
  const output = result.stdout.trim();
  return output.length > 0 ? output : null;
}

export function gitLastCommitDate(root: string): string | null {
  return git(root, ['log', '-1', '--format=%cI']);
}

export function gitLatestTag(root: string): string | null {
  return git(root, ['describe', '--tags', '--abbrev=0']);
}

export function gitCurrentRef(root: string): string | null {
  return git(root, ['rev-parse', 'HEAD']);
}

export function gitDefaultBranch(root: string): string | null {
  return git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
}

/** Parses `git@github.com:owner/repo.git` and `https://github.com/owner/repo.git`. */
export function gitRemoteRepo(root: string): { owner: string; name: string } | null {
  const remote = git(root, ['config', '--get', 'remote.origin.url']);
  if (!remote) return null;

  const match = /github\.com[:/](?<owner>[^/]+)\/(?<name>[^/\s]+?)(?:\.git)?$/.exec(remote);
  if (!match?.groups) return null;
  return { owner: match.groups.owner, name: match.groups.name };
}
