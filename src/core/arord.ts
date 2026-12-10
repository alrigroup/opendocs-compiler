/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { loadDivisionRegistry, resolveDivision } from './divisions.js';
import { CompilerError } from './errors.js';
import type { ArordRecord, DivisionRegistry, LicenseId, ProjectStatus } from './types.js';

/** Fixed location of the ownership record at a repository root. */
export const ARORD_FILENAME = 'alri-responsibility.arord';
export const ARORD_MAGIC = 'ALRI-OPEN-RESPONSIBILITY';
export const ARORD_VERSION = 1;

const LICENSES: LicenseId[] = ['ARGNL', 'ARGLP', 'ARGLFU', 'ARGLR'];
const STATUSES: ProjectStatus[] = ['stable', 'beta', 'alpha', 'rc', 'deprecated'];

/** GitHub handle: alphanumeric with single inner hyphens, 39 characters max. */
const HANDLE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const TEAM_SLUG = /^[a-z0-9][a-z0-9-]{1,47}$/;
const REPO_SLUG = /^[a-zA-Z0-9._-]{1,100}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/;
const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

const KNOWN_FIELDS = new Set([
  'repository',
  'company',
  'division',
  'license',
  'team',
  'team-name',
  'lead',
  'maintainers',
  'reviewers',
  'security',
  'status',
  'since',
  'note',
]);

const REQUIRED_FIELDS = ['repository', 'company', 'division', 'license', 'team', 'team-name', 'lead'];

/** Structured failure of the `.arord` grammar, pointing at the offending line. */
export class ArordError extends CompilerError {
  public readonly line: number;

  constructor(code: string, line: number, message: string, hint?: string) {
    super(code, line > 0 ? `alri-responsibility.arord:${line}: ${message}` : message, hint);
    this.name = 'ArordError';
    this.line = line;
  }
}

export interface ParseArordOptions {
  registry?: DivisionRegistry;
  /** Repository name the record must declare, when known (usually the directory name). */
  expectedRepository?: string;
}

/**
 * Parses the ALRI Open Responsibility Document format.
 *
 * Grammar (version 1):
 *
 * ```
 * ALRI-OPEN-RESPONSIBILITY 1
 * <blank or #comment lines>
 * <key>:<value>
 * ```
 *
 * Values are taken verbatim (trimmed); there is no quoting, escaping, nesting or
 * implicit typing. Unknown or duplicated keys fail closed, so a typo can never be
 * silently ignored the way it can in YAML.
 */
export function parseArord(text: string, options: ParseArordOptions = {}): ArordRecord {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const magic = (lines[0] ?? '').trim();
  const expectedMagic = `${ARORD_MAGIC} ${ARORD_VERSION}`;

  if (magic !== expectedMagic) {
    throw new ArordError(
      'E_ARORD_MAGIC',
      1,
      `First line must be exactly "${expectedMagic}".`,
      'Every record starts with the format magic and version, like the .arod schema version.',
    );
  }

  const fields = new Map<string, { value: string; line: number }>();

  for (let index = 1; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    const line = index + 1;

    if (trimmed.length === 0 || trimmed.startsWith('#')) continue;

    const match = /^([a-z][a-z0-9-]*):(.*)$/.exec(trimmed);
    if (!match) {
      throw new ArordError(
        'E_ARORD_SYNTAX',
        line,
        'Expected "key: value".',
        'Only key/value lines and # comments are allowed after the magic line.',
      );
    }

    const [, key, rawValue] = match;
    if (!KNOWN_FIELDS.has(key)) {
      throw new ArordError(
        'E_ARORD_UNKNOWN_FIELD',
        line,
        `Unknown field "${key}".${suggest(key)}`,
        `Allowed fields: ${[...KNOWN_FIELDS].join(', ')}.`,
      );
    }

    if (fields.has(key)) {
      throw new ArordError(
        'E_ARORD_DUPLICATE_FIELD',
        line,
        `Field "${key}" is already declared on line ${fields.get(key)!.line}.`,
      );
    }

    const value = rawValue.trim();
    if (value.length === 0) {
      throw new ArordError('E_ARORD_EMPTY_VALUE', line, `Field "${key}" has no value.`);
    }
    if (value.length > 320) {
      throw new ArordError('E_ARORD_VALUE_TOO_LONG', line, `Field "${key}" exceeds 320 characters.`);
    }

    fields.set(key, { value, line });
  }

  const missing = REQUIRED_FIELDS.filter((key) => !fields.has(key));
  if (missing.length > 0) {
    throw new ArordError(
      'E_ARORD_MISSING_FIELD',
      0,
      `Missing required field(s): ${missing.join(', ')}.`,
      'See docs/arord-spec.md for the complete field table.',
    );
  }

  const registry = options.registry ?? loadDivisionRegistry();
  const read = (key: string): string => fields.get(key)!.value;
  const at = (key: string): number => fields.get(key)!.line;

  const repository = read('repository');
  if (!REPO_SLUG.test(repository)) {
    throw new ArordError(
      'E_ARORD_REPOSITORY',
      at('repository'),
      `"${repository}" is not a valid repository slug (^[a-zA-Z0-9._-]{1,100}$).`,
    );
  }
  if (
    options.expectedRepository &&
    repository.toLowerCase() !== options.expectedRepository.toLowerCase()
  ) {
    throw new ArordError(
      'E_ARORD_REPOSITORY_MISMATCH',
      at('repository'),
      `Record declares "${repository}" but the repository is "${options.expectedRepository}".`,
      'A record may only claim the repository it lives in.',
    );
  }

  const assetOwner = registry.asset_owner ?? holdingDivisionName(registry);
  const company = read('company');
  if (!assetOwner || company.toLowerCase() !== assetOwner.toLowerCase()) {
    throw new ArordError(
      'E_ARORD_COMPANY',
      at('company'),
      `"${company}" is not the asset owner of the group.`,
      assetOwner
        ? `Declared asset owner is "${assetOwner}" (schema/divisions.json).`
        : 'Add "asset_owner" to schema/divisions.json.',
    );
  }

  const divisionSource = read('division');
  const divisionRecord = resolveDivision(divisionSource, registry);
  if (!divisionRecord) {
    throw new ArordError(
      'E_ARORD_DIVISION',
      at('division'),
      `"${divisionSource}" is not in the canonical division registry.`,
      `Allowed divisions: ${registry.divisions.map((division) => division.name).join(', ')}.`,
    );
  }

  const license = read('license').toUpperCase() as LicenseId;
  if (!LICENSES.includes(license)) {
    throw new ArordError(
      'E_ARORD_LICENSE',
      at('license'),
      `"${read('license')}" is not an approved ARGL license.`,
      `Allowed: ${LICENSES.join(', ')}.`,
    );
  }

  const team = read('team');
  if (!TEAM_SLUG.test(team)) {
    throw new ArordError(
      'E_ARORD_TEAM',
      at('team'),
      `"${team}" must be a lowercase team slug (^[a-z0-9][a-z0-9-]{1,47}$).`,
      'The slug is the stable identifier; "team-name" carries the human spelling.',
    );
  }

  const teamName = read('team-name');
  if (teamName.length > 80) {
    throw new ArordError('E_ARORD_TEAM_NAME', at('team-name'), 'team-name exceeds 80 characters.');
  }

  const lead = normalizeHandle(read('lead'));
  if (!HANDLE.test(lead)) {
    throw new ArordError(
      'E_ARORD_HANDLE',
      at('lead'),
      `"${read('lead')}" is not a valid GitHub handle.`,
      'Handles are the only identity the portal can verify.',
    );
  }

  const maintainers = fields.has('maintainers')
    ? parseHandleList(read('maintainers'), at('maintainers'))
    : [lead];
  if (!maintainers.includes(lead)) {
    throw new ArordError(
      'E_ARORD_LEAD_NOT_MAINTAINER',
      at('lead'),
      `Lead "@${lead}" is not listed in maintainers.`,
      'The accountable lead is always a maintainer; add the handle to the list.',
    );
  }

  const reviewers = fields.has('reviewers')
    ? parseHandleList(read('reviewers'), at('reviewers'))
    : [];

  const record: ArordRecord = {
    repository,
    company: assetOwner,
    division: divisionRecord.name,
    license,
    team,
    teamName,
    lead,
    maintainers,
    reviewers,
  };

  if (fields.has('security')) {
    const security = read('security');
    if (!EMAIL.test(security)) {
      throw new ArordError(
        'E_ARORD_SECURITY',
        at('security'),
        `"${security}" is not a valid e-mail address.`,
      );
    }
    record.security = security;
  }

  if (fields.has('status')) {
    const status = read('status').toLowerCase() as ProjectStatus;
    if (!STATUSES.includes(status)) {
      throw new ArordError(
        'E_ARORD_STATUS',
        at('status'),
        `"${read('status')}" is not a project status.`,
        `Allowed: ${STATUSES.join(', ')}.`,
      );
    }
    record.status = status;
  }

  if (fields.has('since')) {
    const since = read('since');
    if (!DATE.test(since) || Number.isNaN(Date.parse(`${since}T00:00:00Z`))) {
      throw new ArordError('E_ARORD_SINCE', at('since'), `"${since}" must be a calendar date (YYYY-MM-DD).`);
    }
    record.since = since;
  }

  if (fields.has('note')) {
    const note = read('note');
    if (note.length > 280) {
      throw new ArordError('E_ARORD_NOTE', at('note'), 'note exceeds 280 characters.');
    }
    record.note = note;
  }

  return record;
}

/** Serializes a record back to the canonical format, used for scaffolding and tests. */
export function stringifyArord(record: ArordRecord): string {
  const lines = [
    `${ARORD_MAGIC} ${ARORD_VERSION}`,
    '',
    '# Canonical ownership record for this repository.',
    '# The README.md header and CODEOWNERS are generated from this file.',
    '',
    `repository: ${record.repository}`,
    `company: ${record.company}`,
    `division: ${record.division}`,
    `license: ${record.license}`,
    '',
    `team: ${record.team}`,
    `team-name: ${record.teamName}`,
    `lead: @${record.lead}`,
    `maintainers: ${record.maintainers.map((handle) => `@${handle}`).join(', ')}`,
  ];

  if (record.reviewers.length > 0) {
    lines.push(`reviewers: ${record.reviewers.map((handle) => `@${handle}`).join(', ')}`);
  }
  if (record.security) lines.push(`security: ${record.security}`);
  if (record.status) lines.push(`status: ${record.status}`);
  if (record.since) lines.push(`since: ${record.since}`);
  if (record.note) lines.push(`note: ${record.note}`);

  return `${lines.join('\n')}\n`;
}

function parseHandleList(value: string, line: number): string[] {
  const handles = value
    .split(',')
    .map((entry) => normalizeHandle(entry))
    .filter((entry) => entry.length > 0);

  if (handles.length === 0) {
    throw new ArordError('E_ARORD_HANDLE_LIST', line, 'List must contain at least one handle.');
  }
  if (handles.length > 20) {
    throw new ArordError('E_ARORD_HANDLE_LIST', line, 'At most 20 handles per list.');
  }

  for (const handle of handles) {
    if (!HANDLE.test(handle)) {
      throw new ArordError('E_ARORD_HANDLE', line, `"${handle}" is not a valid GitHub handle.`);
    }
  }

  return [...new Set(handles)];
}

function normalizeHandle(value: string): string {
  return value.trim().replace(/^@+/, '');
}

function holdingDivisionName(registry: DivisionRegistry): string | undefined {
  return registry.divisions.find((division) => division.kind === 'holding')?.name;
}

/** Cheap nearest-field suggestion, so typos point at the right key. */
function suggest(key: string): string {
  let best: string | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const candidate of KNOWN_FIELDS) {
    const distance = levenshtein(key, candidate);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }

  return best && bestDistance <= 3 ? ` Did you mean "${best}"?` : '';
}

function levenshtein(a: string, b: string): number {
  const rows = a.length + 1;
  const columns = b.length + 1;
  const matrix = Array.from({ length: rows }, (_, row) => [row, ...Array<number>(columns - 1).fill(0)]);
  for (let column = 1; column < columns; column += 1) matrix[0][column] = column;

  for (let row = 1; row < rows; row += 1) {
    for (let column = 1; column < columns; column += 1) {
      const cost = a[row - 1] === b[column - 1] ? 0 : 1;
      matrix[row][column] = Math.min(
        matrix[row - 1][column] + 1,
        matrix[row][column - 1] + 1,
        matrix[row - 1][column - 1] + cost,
      );
    }
  }

  return matrix[rows - 1][columns - 1];
}
