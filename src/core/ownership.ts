/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { basename, join } from 'node:path';
import { ARORD_FILENAME, parseArord } from './arord.js';
import { loadDivisionRegistry } from './divisions.js';
import { CompilerError } from './errors.js';
import { fileExists, readTextFile, writeFileAtomic } from './fsx.js';
import { sha256Hex } from './hash.js';
import { parseOwnership } from './metadata.js';
import type { ArordRecord, ResolvedOwnership } from './types.js';

export interface ResolveOwnershipOptions {
  root: string;
  readme: string;
  /**
   * Explicit record path. Used by the demo corpus and by monorepos; the file is still
   * parsed by the same strict grammar, so this is a location override, not a bypass.
   */
  ownershipPath?: string;
  /** Repository name the record must declare. */
  expectedRepository?: string;
}

export interface OwnershipResolution {
  ownership: ResolvedOwnership;
  warnings: string[];
}

/**
 * Resolves who is accountable for a repository.
 *
 * `alri-responsibility.arord` is canonical. The legacy README header is still accepted
 * during the migration window, but it carries no lead, no team slug and no digest, so it
 * cannot drive `CODEOWNERS` or the portal credits panel.
 */
export function resolveOwnership(options: ResolveOwnershipOptions): OwnershipResolution {
  const warnings: string[] = [];
  const path = options.ownershipPath ?? join(options.root, ARORD_FILENAME);
  const registry = loadDivisionRegistry();

  if (fileExists(path)) {
    const text = readTextFile(path);
    const record = parseArord(text, {
      registry,
      ...(options.expectedRepository ? { expectedRepository: options.expectedRepository } : {}),
    });

    return {
      ownership: {
        division: record.division,
        team: record.teamName,
        license: record.license,
        ...(record.status ? { status: record.status } : {}),
        evidence: {
          source: 'arord',
          file: basename(path),
          sha256: sha256Hex(text),
          lead: record.lead,
          teamSlug: record.team,
          maintainers: record.maintainers,
          reviewers: record.reviewers,
          security: record.security ?? null,
          company: record.company,
          since: record.since ?? null,
        },
      },
      warnings,
    };
  }

  if (options.ownershipPath) {
    throw new CompilerError(
      'E_ARORD_MISSING',
      `Ownership record not found at ${path}.`,
      'Point --ownership at an existing alri-responsibility.arord file.',
    );
  }

  warnings.push(
    `README.md ownership header is deprecated; add ${ARORD_FILENAME} (see docs/arord-spec.md).`,
  );

  const legacy = parseOwnership(options.readme);
  const assetOwner = registry.asset_owner ?? 'ALRI GROUP';

  return {
    ownership: {
      division: legacy.division,
      team: legacy.team,
      license: legacy.license,
      evidence: {
        source: 'readme',
        file: null,
        sha256: null,
        lead: null,
        teamSlug: null,
        maintainers: [],
        reviewers: [],
        security: null,
        company: assetOwner,
        since: null,
      },
    },
    warnings,
  };
}

/** Single-line header written into README.md. Generated, never hand-edited. */
export function renderReadmeHeader(record: ArordRecord): string {
  return [
    `> **Company:** ${record.company}`,
    `**Division:** ${record.division}`,
    `**Team:** ${record.teamName}`,
    `**Lead:** @${record.lead}`,
    `**License:** ${record.license}`,
  ].join(' | ');
}

/**
 * Replaces the existing ownership line in place, or inserts the header after the title
 * block. Idempotent: running it twice produces the same file.
 */
export function applyReadmeHeader(readme: string, header: string): { readme: string; changed: boolean } {
  const lines = readme.split('\n');
  const existing = findLine(lines, /^>\s*\*\*(Company|Division):\*\*/);
  if (existing >= 0) {
    if (lines[existing] === header) return { readme, changed: false };
    lines[existing] = header;
    return { readme: lines.join('\n'), changed: true };
  }

  // ALRI READMEs place the header immediately before the "> **Tags:**" line.
  const tags = findLine(lines, /^>\s*\*\*Tags:\*\*/);
  if (tags >= 0) {
    lines.splice(tags, 0, header);
    return { readme: lines.join('\n'), changed: true };
  }

  const sectionHeading = findLine(lines, /^##\s+/);
  const rule = findLine(lines, /^---\s*$/);
  const anchor = sectionHeading >= 0 ? sectionHeading : rule;
  if (anchor >= 0) {
    lines.splice(anchor, 0, header, '');
    return { readme: lines.join('\n'), changed: true };
  }

  const trailing = readme.endsWith('\n') ? '' : '\n';
  return { readme: `${readme}${trailing}\n${header}\n`, changed: true };
}

/** Path-to-owner map for GitHub. One line today: the whole repository. */
export function renderCodeowners(record: ArordRecord): string {
  const owners = [...new Set([record.lead, ...record.maintainers, ...record.reviewers])]
    .map((handle) => `@${handle}`)
    .join(' ');

  return [
    '# Generated from alri-responsibility.arord by opendocs-compiler.',
    '# Do not edit by hand: run `opendocs-compiler ownership write`.',
    `* ${owners}`,
    '',
  ].join('\n');
}

export interface WriteArtifactsOptions {
  root: string;
  record: ArordRecord;
  /** When false, only reports what would change. */
  write?: boolean;
}

export interface WriteArtifactsResult {
  readmeChanged: boolean;
  codeownersChanged: boolean;
  codeownersPath: string;
}

/** Propagates the record to the derived artifacts: README header and CODEOWNERS. */
export function writeOwnershipArtifacts(options: WriteArtifactsOptions): WriteArtifactsResult {
  const readmePath = join(options.root, 'README.md');
  const codeownersPath = join(options.root, 'CODEOWNERS');
  const header = renderReadmeHeader(options.record);

  const readme = readTextFile(readmePath);
  const applied = applyReadmeHeader(readme, header);

  const codeowners = renderCodeowners(options.record);
  const currentCodeowners = fileExists(codeownersPath) ? readTextFile(codeownersPath) : null;
  const codeownersChanged = currentCodeowners !== codeowners;

  if (options.write !== false) {
    if (applied.changed) writeFileAtomic(readmePath, applied.readme);
    if (codeownersChanged) writeFileAtomic(codeownersPath, codeowners);
  }

  return { readmeChanged: applied.changed, codeownersChanged, codeownersPath };
}

function findLine(lines: string[], pattern: RegExp): number {
  for (let index = 0; index < lines.length; index += 1) {
    if (pattern.test(lines[index])) return index;
  }
  return -1;
}
