/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { CompilerError } from './errors.js';
import { fileExists, readTextFile } from './fsx.js';
import {
  DOC_SOURCE_PATHS,
  gitCurrentRef,
  gitDefaultBranch,
  gitLastCommitDate,
  gitLastCommitTouching,
  gitLatestTag,
  gitRemoteRepo,
} from './git.js';
import { loadDivisionRegistry, resolveDivision } from './divisions.js';
import type { LicenseId, ProjectStatus } from './types.js';

const SEMVER = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;
const LICENSES: LicenseId[] = ['ARGNL', 'ARGLP', 'ARGLFU', 'ARGLR'];
const STATUSES: ProjectStatus[] = ['stable', 'beta', 'alpha', 'rc', 'deprecated'];

export interface Ownership {
  division: string;
  team: string;
  license: LicenseId;
}

export interface ProjectIdentity {
  owner: string;
  name: string;
}

const OWNERSHIP_PATTERN =
  /\*\*Division:\*\*\s*(?<division>[^|\n]+?)\s*\|\s*\*\*(?:Maintainer Team|Team):\*\*\s*(?<team>[^|\n]+?)\s*\|\s*\*\*License:\*\*\s*(?<license>[A-Za-z0-9_-]+)/;

const TAGS_PATTERN = /^>\s*\*\*Tags:\*\*\s*(?<tags>.+)$/m;

/** Strips fenced code blocks (``` / ~~~) so examples never become metadata. */
export function stripFencedCode(markdown: string): string {
  const output: string[] = [];
  let fence: string | null = null;

  for (const line of markdown.split(/\r?\n/)) {
    const trimmed = line.trim();
    const opener = /^(`{3,}|~{3,})/.exec(trimmed);
    if (fence === null && opener) {
      fence = opener[1][0];
      output.push('');
      continue;
    }
    if (fence !== null) {
      if (opener && opener[1][0] === fence) {
        fence = null;
      }
      output.push('');
      continue;
    }
    output.push(line);
  }
  return output.join('\n');
}

/**
 * Extracts the legacy ownership block from README.md.
 *
 * Kept only for the migration window: `alri-responsibility.arord` is canonical and the
 * README header is now generated from it. A header without a record carries no lead, no
 * team slug and no digest, so it cannot drive CODEOWNERS or the portal credits panel.
 */
export function parseOwnership(readme: string): Ownership {
  const match = OWNERSHIP_PATTERN.exec(stripFencedCode(readme));

  if (!match?.groups) {
    throw new CompilerError(
      'E_OWNERSHIP_MISSING',
      'README.md is missing the mandatory ownership header.',
      'Add: > **Company:** ALRI Group | **Division:** ALRI Development | **Team:** Core Infrastructure | **Lead:** @handle | **License:** ARGLP',
    );
  }

  const divisionSource = match.groups.division;
  const teamSource = match.groups.team;
  const licenseSource = match.groups.license;

  const divisionRecord = resolveDivision(divisionSource, loadDivisionRegistry());
  if (!divisionRecord) {
    throw new CompilerError(
      'E_DIVISION_UNKNOWN',
      `Division "${divisionSource.trim()}" is not in the canonical registry.`,
      'Allowed divisions are listed in schema/divisions.json (opendocs-compiler).',
    );
  }

  const team = teamSource.trim();
  if (team.length === 0 || team.length > 80) {
    throw new CompilerError('E_TEAM_INVALID', 'Maintainer Team must be between 1 and 80 characters.');
  }

  const license = licenseSource.trim().toUpperCase() as LicenseId;
  if (!LICENSES.includes(license)) {
    throw new CompilerError(
      'E_LICENSE_INVALID',
      `License "${licenseSource}" is not an approved ARGL license.`,
      `Allowed: ${LICENSES.join(', ')}`,
    );
  }

  return { division: divisionRecord.name, team, license };
}

/** Extracts the first markdown H1 (outside code fences) as the project title. */
export function parseTitle(readme: string, fallback: string): string {
  const source = stripFencedCode(readme);
  const markdownHeading = /^#\s+(?<title>.+)$/m.exec(source);
  if (markdownHeading?.groups) {
    return stripInlineMarkdown(markdownHeading.groups.title).slice(0, 120);
  }

  const htmlHeading = /<h1[^>]*>(?<title>[\s\S]*?)<\/h1>/i.exec(source);
  if (htmlHeading?.groups) {
    const title = stripInlineMarkdown(htmlHeading.groups.title.replace(/\s+/g, ' ')).slice(0, 120);
    if (title.length > 0) return title;
  }

  return stripInlineMarkdown(fallback).slice(0, 120);
}

/** First human paragraph after the title, excluding badges, images and ownership blocks. */
export function parseDescription(readme: string): string | undefined {
  const lines = stripFencedCode(readme).split(/\r?\n/);
  let started = false;
  const collected: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!started) {
      if (trimmed.startsWith('# ')) {
        started = true;
      }
      continue;
    }
    if (trimmed.length === 0 || /^#{1,6}\s/.test(trimmed)) {
      if (collected.length > 0) break;
      continue;
    }
    if (
      trimmed.startsWith('>') ||
      trimmed.startsWith('<') ||
      trimmed.startsWith('![') ||
      trimmed.startsWith('[![') ||
      trimmed.startsWith('---') ||
      /^\|/.test(trimmed)
    ) {
      if (collected.length > 0) break;
      continue;
    }
    collected.push(trimmed);
  }

  if (collected.length === 0) return undefined;
  const text = stripInlineMarkdown(collected.join(' ')).replace(/\s+/g, ' ').trim();
  if (text.length === 0) return undefined;
  return text.slice(0, 280);
}

export function parseTags(readme: string): string[] | undefined {
  const match = TAGS_PATTERN.exec(stripFencedCode(readme));
  if (!match?.groups) return undefined;
  return parseTagList(match.groups.tags);
}

/** Normalizes a free-form comma list into schema-compliant tags. */
export function parseTagList(raw: string): string[] {
  const tags = raw
    .split(',')
    .map((tag) =>
      tag
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32),
    )
    .filter((tag) => tag.length > 0);

  return Array.from(new Set(tags)).slice(0, 20);
}

/** Strips inline Markdown emphasis, code ticks and link syntax. */
export function stripInlineMarkdown(value: string): string {
  return value
    .replace(/!\[(?<alt>[^\]]*)\]\([^)]*\)/g, '$<alt>')
    .replace(/\[(?<label>[^\]]*)\]\([^)]*\)/g, '$<label>')
    .replace(/`{1,3}(?<code>[^`]*)`{1,3}/g, '$<code>')
    .replace(/\*\*(?<bold>[^*]+)\*\*/g, '$<bold>')
    .replace(/__(?<bold>[^_]+)__/g, '$<bold>')
    .replace(/(?<!\w)\*(?<italic>[^*]+)\*(?!\w)/g, '$<italic>')
    .replace(/<[^>]+>/g, '')
    .trim();
}

export function normalizeStatus(value: string | undefined): ProjectStatus {
  if (!value) return 'stable';
  const status = value.trim().toLowerCase() as ProjectStatus;
  if (!STATUSES.includes(status)) {
    throw new CompilerError('E_STATUS_INVALID', `Status "${value}" is invalid. Allowed: ${STATUSES.join(', ')}`);
  }
  return status;
}

/** Resolves project version with a documented precedence chain. */
export function detectVersion(root: string, explicit?: string): string {
  const candidates: Array<{ source: string; value: string | null | undefined }> = [
    { source: 'flag --version', value: explicit },
    { source: 'package.json', value: readPackageVersion(root) },
    { source: '*.arappmanifest', value: readManifestVersion(root) },
    { source: 'git tag', value: gitLatestTag(root) },
  ];

  for (const candidate of candidates) {
    if (!candidate.value) continue;
    const normalized = candidate.value.trim().replace(/^v/i, '');
    if (SEMVER.test(normalized)) return normalized;
    if (candidate.source === 'flag --version') {
      throw new CompilerError('E_VERSION_INVALID', `Version "${candidate.value}" is not strict SemVer.`);
    }
  }
  return '0.0.0';
}

/** Resolves updated_at deterministically for CI builds. */
/**
 * `updated_at` is scoped to the documentation sources, not to the repository head, so
 * recompiling after a code-only commit does not change the manifest digest.
 */
export function resolveUpdatedAt(root: string, explicit?: string, previous?: string): string {
  if (explicit) return toIsoInstant(explicit, 'flag --updated-at');

  const epoch = process.env.SOURCE_DATE_EPOCH;
  if (epoch && /^\d+$/.test(epoch)) {
    return new Date(Number.parseInt(epoch, 10) * 1000).toISOString();
  }

  const docsCommit = gitLastCommitTouching(root, DOC_SOURCE_PATHS);
  if (docsCommit) return toIsoInstant(docsCommit.date, 'git documentation commit date');

  const commitDate = gitLastCommitDate(root);
  if (commitDate) return toIsoInstant(commitDate, 'git commit date');

  if (previous) return previous;
  return new Date().toISOString();
}

function toIsoInstant(value: string, source: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new CompilerError('E_TIMESTAMP_INVALID', `Invalid timestamp from ${source}: ${value}`);
  }
  return date.toISOString();
}

function readPackageVersion(root: string): string | null {
  const path = join(root, 'package.json');
  if (!fileExists(path)) return null;
  try {
    const parsed = JSON.parse(readTextFile(path)) as { version?: unknown };
    return typeof parsed.version === 'string' ? parsed.version : null;
  } catch {
    return null;
  }
}

function readManifestVersion(root: string): string | null {
  let entries: string[];
  try {
    entries = readdirSync(root).filter((name) => name.endsWith('.arappmanifest')).sort();
  } catch {
    return null;
  }
  for (const entry of entries) {
    try {
      const parsed = JSON.parse(readTextFile(join(root, entry))) as { version?: unknown };
      if (typeof parsed.version === 'string' && parsed.version.length > 0) return parsed.version;
    } catch {
      // ignore malformed manifests; version resolution is best-effort
    }
  }
  return null;
}

/** Resolves `owner/name` used to build GitHub blob/raw URLs. */
export function detectRepoIdentity(root: string, explicitName?: string): ProjectIdentity {
  const fromEnv = process.env.GITHUB_REPOSITORY;
  if (fromEnv && /^[^/]+\/[^/]+$/.test(fromEnv)) {
    const [owner, name] = fromEnv.split('/');
    return { owner, name: explicitName ?? name };
  }

  const remote = gitRemoteRepo(root);
  if (remote) return { owner: remote.owner, name: explicitName ?? remote.name };

  return { owner: 'alrigroup', name: explicitName ?? sanitizeRepoName(basename(root)) };
}

/** Resolves the git ref baked into generated GitHub URLs (SHA preferred). */
export function detectRef(root: string, explicit?: string): string {
  if (explicit) return explicit;
  if (process.env.OPENDOCS_REF) return process.env.OPENDOCS_REF;
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  return gitDefaultBranch(root) ?? 'main';
}

/** Full commit SHA when available, otherwise null. */
export function detectCommitSha(root: string): string | null {
  return process.env.GITHUB_SHA ?? gitCurrentRef(root);
}

export function sanitizeRepoName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}
