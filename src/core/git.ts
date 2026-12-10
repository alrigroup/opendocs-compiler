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

/**
 * Paths that count as documentation. `updated_at` and `source.docs_ref` are scoped to
 * these, so a manifest does not churn on every unrelated code commit.
 */
export const DOC_SOURCE_PATHS = ['README.md', 'DOCS.md', 'AGENTS.md', 'docs'];

export interface GitCommit {
  sha: string;
  date: string;
  author: string;
}

/** Last commit that touched any of `paths`, or null when git has no answer. */
export function gitLastCommitTouching(root: string, paths: string[]): GitCommit | null {
  const output = git(root, ['log', '-1', '--format=%H%x00%cI%x00%an', '--', ...paths]);
  if (!output) return null;

  const [sha, date, author] = output.split('\u0000');
  if (!sha || !/^[a-f0-9]{40}$/.test(sha) || !date) return null;
  return { sha, date, author: author ?? '' };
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
