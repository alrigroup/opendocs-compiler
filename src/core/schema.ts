/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { loadDivisionRegistry, resolveDivision } from './divisions.js';
import { AR_OD_SCHEMA_VERSION } from './types.js';
import type { Block, DivisionRegistry, ValidationIssue, ValidationResult } from './types.js';

const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEMVER = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;
const ISO_INSTANT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?Z$/;
const REPO_SLUG = /^[a-zA-Z0-9._-]{1,100}$/;
const TAG_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;
const GITHUB_URL = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/(blob|tree)\/[^\s]+$/;
const IMAGE_URL = /^https:\/\/(raw\.githubusercontent\.com|cdn\.alrigroup\.com)\/[^\s]+$/;
const LICENSES = ['ARGNL', 'ARGLP', 'ARGLFU', 'ARGLR'];
const STATUSES = ['stable', 'beta', 'alpha', 'rc', 'deprecated'];
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const CALLOUTS = ['note', 'tip', 'warning', 'caution'];

const ROOT_KEYS = new Set(['schema_version', 'metadata', 'executive_summary', 'chapters', 'source']);
const SOURCE_KEYS = new Set(['docs_ref', 'docs_updated_at', 'ownership']);
const OWNERSHIP_KEYS = new Set(['path', 'sha256']);
const HANDLE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const HEX64 = /^[a-f0-9]{64}$/;
const METADATA_KEYS = new Set([
  'repository',
  'title',
  'division',
  'team',
  'version',
  'license',
  'status',
  'updated_at',
  'tags',
  'description',
  'lead',
]);
const CHAPTER_KEYS = new Set(['id', 'order', 'title', 'category', 'sections']);
const SECTION_KEYS = new Set(['id', 'order', 'title', 'blocks']);

/**
 * Strict structural validation of a parsed `alri-opendocs.arod` value.
 * Unknown properties, unknown block types and unknown divisions are rejected.
 */
export function validateArod(
  value: unknown,
  registry: DivisionRegistry = loadDivisionRegistry(),
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const add = (path: string, message: string): void => {
    issues.push({ path, message });
  };

  if (!isRecord(value)) {
    add('$', 'Document must be a JSON object.');
    return { ok: false, issues };
  }

  rejectUnknownKeys(value, ROOT_KEYS, '$', add);

  if (value.schema_version !== AR_OD_SCHEMA_VERSION) {
    add('$.schema_version', `Must be exactly "${AR_OD_SCHEMA_VERSION}".`);
  }

  validateMetadata(value.metadata, registry, add);
  validateString(value, 'executive_summary', 1, 4000, '$.executive_summary', add);
  validateChapters(value.chapters, add);
  validateSource(value.source, add);

  return { ok: issues.length === 0, issues };
}

function validateMetadata(
  value: unknown,
  registry: DivisionRegistry,
  add: (path: string, message: string) => void,
): void {
  if (!isRecord(value)) {
    add('$.metadata', 'Must be an object.');
    return;
  }
  rejectUnknownKeys(value, METADATA_KEYS, '$.metadata', add);

  if (!isString(value.repository) || !REPO_SLUG.test(value.repository)) {
    add('$.metadata.repository', 'Required slug matching ^[a-zA-Z0-9._-]{1,100}$.');
  }
  validateString(value, 'title', 1, 120, '$.metadata.title', add);
  validateString(value, 'team', 1, 80, '$.metadata.team', add);
  validateString(value, 'description', 1, 280, '$.metadata.description', add, true);

  if (value.lead !== undefined && (!isString(value.lead) || !HANDLE.test(value.lead))) {
    add('$.metadata.lead', 'Optional GitHub handle matching ^[A-Za-z0-9][A-Za-z0-9-]{0,38}$.');
  }

  if (!isString(value.division) || resolveDivision(value.division, registry) === null) {
    add('$.metadata.division', `Must be a canonical division from schema/divisions.json.`);
  }

  if (!isString(value.version) || !SEMVER.test(value.version)) {
    add('$.metadata.version', 'Must be strict SemVer (MAJOR.MINOR.PATCH).');
  }

  if (!isString(value.license) || !LICENSES.includes(value.license)) {
    add('$.metadata.license', `Must be one of: ${LICENSES.join(', ')}.`);
  }

  if (!isString(value.status) || !STATUSES.includes(value.status)) {
    add('$.metadata.status', `Must be one of: ${STATUSES.join(', ')}.`);
  }

  if (!isString(value.updated_at) || !ISO_INSTANT.test(value.updated_at)) {
    add('$.metadata.updated_at', 'Must be an ISO-8601 UTC instant ending in Z.');
  }

  if (!Array.isArray(value.tags)) {
    add('$.metadata.tags', 'Must be an array.');
  } else {
    if (value.tags.length > 20) add('$.metadata.tags', 'At most 20 tags.');
    value.tags.forEach((tag, index) => {
      if (!isString(tag) || !TAG_PATTERN.test(tag)) {
        add(`$.metadata.tags[${index}]`, 'Tag must match ^[a-z0-9][a-z0-9-]{0,31}$.');
      }
    });
  }
}

function validateSource(value: unknown, add: (path: string, message: string) => void): void {
  if (value === undefined) return;
  if (!isRecord(value)) {
    add('$.source', 'Must be an object when present.');
    return;
  }
  rejectUnknownKeys(value, SOURCE_KEYS, '$.source', add);

  if (value.docs_ref !== undefined && (!isString(value.docs_ref) || !COMMIT.test(value.docs_ref))) {
    add('$.source.docs_ref', 'Must be a 40-character lowercase commit SHA.');
  }
  if (
    value.docs_updated_at !== undefined &&
    (!isString(value.docs_updated_at) || !ISO_INSTANT.test(value.docs_updated_at))
  ) {
    add('$.source.docs_updated_at', 'Must be an ISO-8601 UTC instant ending in Z.');
  }

  if (value.ownership === undefined) return;
  if (!isRecord(value.ownership)) {
    add('$.source.ownership', 'Must be an object when present.');
    return;
  }
  rejectUnknownKeys(value.ownership, OWNERSHIP_KEYS, '$.source.ownership', add);

  if (!isString(value.ownership.path) || !/^[A-Za-z0-9._-]{1,120}$/.test(value.ownership.path)) {
    add('$.source.ownership.path', 'Must be a repository-relative file name.');
  }
  if (!isString(value.ownership.sha256) || !HEX64.test(value.ownership.sha256)) {
    add('$.source.ownership.sha256', 'Must be a lowercase hex SHA-256.');
  }
}

function validateChapters(value: unknown, add: (path: string, message: string) => void): void {
  if (!Array.isArray(value) || value.length === 0) {
    add('$.chapters', 'Must be a non-empty array.');
    return;
  }
  if (value.length > 200) add('$.chapters', 'At most 200 chapters.');

  const seenIds = new Set<string>();
  const seenOrders = new Set<number>();

  value.forEach((chapter, chapterIndex) => {
    const path = `$.chapters[${chapterIndex}]`;
    if (!isRecord(chapter)) {
      add(path, 'Must be an object.');
      return;
    }
    rejectUnknownKeys(chapter, CHAPTER_KEYS, path, add);

    if (!isString(chapter.id) || !ID_PATTERN.test(chapter.id) || chapter.id.length > 80) {
      add(`${path}.id`, 'Must be a kebab-case slug (max 80 chars).');
    } else if (seenIds.has(chapter.id)) {
      add(`${path}.id`, `Duplicate chapter id "${chapter.id}".`);
    } else {
      seenIds.add(chapter.id);
    }

    if (!isPositiveInt(chapter.order, 200)) {
      add(`${path}.order`, 'Must be an integer between 1 and 200.');
    } else if (seenOrders.has(chapter.order)) {
      add(`${path}.order`, `Duplicate chapter order ${chapter.order}.`);
    } else {
      seenOrders.add(chapter.order);
    }

    validateString(chapter, 'title', 1, 160, `${path}.title`, add);
    validateString(chapter, 'category', 1, 60, `${path}.category`, add, true);

    if (!Array.isArray(chapter.sections) || chapter.sections.length === 0) {
      add(`${path}.sections`, 'Must be a non-empty array.');
      return;
    }
    if (chapter.sections.length > 500) add(`${path}.sections`, 'At most 500 sections.');

    const sectionIds = new Set<string>();
    const sectionOrders = new Set<number>();
    chapter.sections.forEach((section, sectionIndex) => {
      validateSection(section, `${path}.sections[${sectionIndex}]`, sectionIds, sectionOrders, add);
    });
  });
}

function validateSection(
  value: unknown,
  path: string,
  sectionIds: Set<string>,
  sectionOrders: Set<number>,
  add: (path: string, message: string) => void,
): void {
  if (!isRecord(value)) {
    add(path, 'Must be an object.');
    return;
  }
  rejectUnknownKeys(value, SECTION_KEYS, path, add);

  if (!isString(value.id) || !ID_PATTERN.test(value.id) || value.id.length > 80) {
    add(`${path}.id`, 'Must be a kebab-case slug (max 80 chars).');
  } else if (sectionIds.has(value.id)) {
    add(`${path}.id`, `Duplicate section id "${value.id}".`);
  } else {
    sectionIds.add(value.id);
  }

  if (!isPositiveInt(value.order, 500)) {
    add(`${path}.order`, 'Must be an integer between 1 and 500.');
  } else if (sectionOrders.has(value.order)) {
    add(`${path}.order`, `Duplicate section order ${value.order}.`);
  } else {
    sectionOrders.add(value.order);
  }

  validateString(value, 'title', 1, 160, `${path}.title`, add);

  if (!Array.isArray(value.blocks)) {
    add(`${path}.blocks`, 'Must be an array.');
    return;
  }
  if (value.blocks.length > 2000) add(`${path}.blocks`, 'At most 2000 blocks per section.');
  value.blocks.forEach((block, index) => {
    validateBlock(block, `${path}.blocks[${index}]`, add);
  });
}

const BLOCK_KEYS: Record<Block['type'], Set<string>> = {
  heading: new Set(['type', 'level', 'text']),
  paragraph: new Set(['type', 'text']),
  code: new Set(['type', 'language', 'filename', 'code']),
  callout: new Set(['type', 'variant', 'title', 'text']),
  table: new Set(['type', 'headers', 'rows']),
  list: new Set(['type', 'ordered', 'items']),
  api_endpoint: new Set(['type', 'method', 'path', 'description']),
  source_ref: new Set(['type', 'label', 'file', 'line_start', 'line_end', 'github_url']),
  image: new Set(['type', 'src', 'alt', 'caption']),
  divider: new Set(['type']),
};

function validateBlock(value: unknown, path: string, add: (path: string, message: string) => void): void {
  if (!isRecord(value)) {
    add(path, 'Must be an object.');
    return;
  }
  const type = value.type;
  if (!isString(type) || !(type in BLOCK_KEYS)) {
    add(`${path}.type`, `Unsupported block type "${String(type)}".`);
    return;
  }

  const blockType = type as Block['type'];
  rejectUnknownKeys(value, BLOCK_KEYS[blockType], path, add);

  switch (blockType) {
    case 'heading':
      if (!isPositiveInt(value.level, 6)) add(`${path}.level`, 'Must be 1..6.');
      validateString(value, 'text', 1, 200, `${path}.text`, add);
      break;
    case 'paragraph':
      validateString(value, 'text', 1, 20000, `${path}.text`, add);
      break;
    case 'code':
      if (!isString(value.language) || !/^[a-z0-9+#._-]{0,32}$/.test(value.language)) {
        add(`${path}.language`, 'Must match ^[a-z0-9+#._-]{0,32}$.');
      }
      validateString(value, 'filename', 1, 200, `${path}.filename`, add, true);
      if (!isString(value.code)) add(`${path}.code`, 'Must be a string.');
      break;
    case 'callout':
      if (!isString(value.variant) || !CALLOUTS.includes(value.variant)) {
        add(`${path}.variant`, `Must be one of: ${CALLOUTS.join(', ')}.`);
      }
      validateString(value, 'title', 1, 120, `${path}.title`, add, true);
      validateString(value, 'text', 1, 4000, `${path}.text`, add);
      break;
    case 'table':
      validateTable(value, path, add);
      break;
    case 'list':
      if (typeof value.ordered !== 'boolean') add(`${path}.ordered`, 'Must be a boolean.');
      if (!Array.isArray(value.items) || value.items.length === 0) {
        add(`${path}.items`, 'Must be a non-empty array.');
      } else {
        if (value.items.length > 200) add(`${path}.items`, 'At most 200 items.');
        value.items.forEach((item, index) => {
          if (!isString(item) || item.length === 0 || item.length > 2000) {
            add(`${path}.items[${index}]`, 'Item must be a non-empty string (max 2000).');
          }
        });
      }
      break;
    case 'api_endpoint':
      if (!isString(value.method) || !METHODS.includes(value.method)) {
        add(`${path}.method`, `Must be one of: ${METHODS.join(', ')}.`);
      }
      if (!isString(value.path) || !/^\/[^\s]*$/.test(value.path) || value.path.length > 300) {
        add(`${path}.path`, 'Must start with "/" and contain no whitespace.');
      }
      validateString(value, 'description', 1, 1000, `${path}.description`, add, true);
      break;
    case 'source_ref':
      validateString(value, 'label', 1, 160, `${path}.label`, add);
      validateString(value, 'file', 1, 300, `${path}.file`, add);
      if (value.line_start !== undefined && !isPositiveInt(value.line_start, 2_000_000)) {
        add(`${path}.line_start`, 'Must be a positive integer.');
      }
      if (value.line_end !== undefined && !isPositiveInt(value.line_end, 2_000_000)) {
        add(`${path}.line_end`, 'Must be a positive integer.');
      }
      if (!isString(value.github_url) || !GITHUB_URL.test(value.github_url)) {
        add(`${path}.github_url`, 'Must be an https://github.com/<owner>/<repo>/(blob|tree)/ URL.');
      }
      break;
    case 'image':
      if (!isString(value.src) || !IMAGE_URL.test(value.src)) {
        add(`${path}.src`, 'Must be an https URL on raw.githubusercontent.com or cdn.alrigroup.com.');
      }
      if (!isString(value.alt) || value.alt.length > 300) {
        add(`${path}.alt`, 'Must be a string up to 300 characters.');
      }
      validateString(value, 'caption', 1, 300, `${path}.caption`, add, true);
      break;
    case 'divider':
      break;
    default:
      break;
  }
}

function validateTable(value: Record<string, unknown>, path: string, add: (path: string, message: string) => void): void {
  const headers = value.headers;
  if (!Array.isArray(headers) || headers.length === 0 || headers.length > 20) {
    add(`${path}.headers`, 'Must be an array of 1..20 strings.');
    return;
  }
  headers.forEach((header, index) => {
    if (!isString(header) || header.length > 200) {
      add(`${path}.headers[${index}]`, 'Header must be a string up to 200 characters.');
    }
  });

  const rows = value.rows;
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 500) {
    add(`${path}.rows`, 'Must be an array of 1..500 rows.');
    return;
  }
  rows.forEach((row, rowIndex) => {
    if (!Array.isArray(row) || row.length === 0 || row.length > 20) {
      add(`${path}.rows[${rowIndex}]`, 'Row must be an array of 1..20 cells.');
      return;
    }
    if (row.length !== headers.length) {
      add(`${path}.rows[${rowIndex}]`, `Row has ${row.length} cells but the table has ${headers.length} headers.`);
    }
    row.forEach((cell, cellIndex) => {
      if (!isString(cell) || cell.length > 2000) {
        add(`${path}.rows[${rowIndex}][${cellIndex}]`, 'Cell must be a string up to 2000 characters.');
      }
    });
  });
}

function validateString(
  container: Record<string, unknown>,
  key: string,
  minLength: number,
  maxLength: number,
  path: string,
  add: (path: string, message: string) => void,
  optional = false,
): void {
  const value = container[key];
  if (value === undefined && optional) return;
  if (!isString(value)) {
    add(path, 'Must be a string.');
    return;
  }
  if (value.length < minLength) add(path, `Must have at least ${minLength} character(s).`);
  if (value.length > maxLength) add(path, `Must have at most ${maxLength} characters.`);
}

function rejectUnknownKeys(
  value: Record<string, unknown>,
  allowed: Set<string>,
  path: string,
  add: (path: string, message: string) => void,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) add(`${path}.${key}`, 'Unknown property is not allowed by the strict schema.');
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isPositiveInt(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max;
}
