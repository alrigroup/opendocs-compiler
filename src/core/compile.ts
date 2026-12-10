/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { CompilerError } from './errors.js';
import { fileExists, listDocsMarkdown, readTextFile } from './fsx.js';
import { sha256Hex } from './hash.js';
import { markdownToChapters, readmeSource, stripMetadataLines, type MarkdownContext, type MarkdownSource } from './markdown.js';
import {
  detectRef,
  detectRepoIdentity,
  detectVersion,
  normalizeStatus,
  parseDescription,
  parseTags,
  parseTagList,
  parseTitle,
  resolveUpdatedAt,
  sanitizeRepoName,
  stripFencedCode,
} from './metadata.js';
import { validateArod } from './schema.js';
import { DOC_SOURCE_PATHS, gitLastCommitTouching } from './git.js';
import { resolveOwnership } from './ownership.js';
import { assertWithinSizeLimit, byteLength, serializeArod } from './serialize.js';
import { AR_OD_SCHEMA_VERSION, type ArodDocument, type Metadata, type SourceProvenance } from './types.js';

export interface CompileOptions {
  root: string;
  outFile: string;
  ref?: string;
  version?: string;
  status?: string;
  updatedAt?: string;
  repository?: string;
  tags?: string;
  summary?: string;
  /** Explicit `alri-responsibility.arord` path; validated by the same parser. */
  ownershipPath?: string;
  lenient?: boolean;
}

export interface CompileResult {
  document: ArodDocument;
  json: string;
  hash: string;
  bytes: number;
  warnings: string[];
  outputPath: string;
}

/** Compiles a repository's Markdown documentation into a validated `.arod` document. */
export function compileRepository(options: CompileOptions): CompileResult {
  const root = options.root;
  const readmePath = join(root, 'README.md');
  if (!fileExists(readmePath)) {
    throw new CompilerError('E_README_MISSING', 'README.md was not found at the repository root.');
  }

  const readme = readTextFile(readmePath);
  const explicitRepository = sanitizeRepoName(options.repository ?? '');
  const identity = detectRepoIdentity(root, explicitRepository.length > 0 ? explicitRepository : undefined);

  const resolvedOwnership = resolveOwnership({
    root,
    readme,
    ...(options.ownershipPath ? { ownershipPath: resolvePath(options.ownershipPath) } : {}),
    expectedRepository: identity.name,
  });
  const ownership = resolvedOwnership.ownership;
  const ref = detectRef(root, options.ref);
  const title = parseTitle(readme, identity.name);
  const description = parseDescription(readme);

  const context: MarkdownContext = { root, repo: identity, ref, warnings: [] };

  const collected = collectSources(root, readme, title, context);
  const chapters = markdownToChapters(collected.sources, context);

  const existingPath = join(root, options.outFile);
  const previousUpdatedAt = readPreviousUpdatedAt(existingPath);

  const metadata: Metadata = {
    repository: identity.name,
    title,
    division: ownership.division,
    team: ownership.team,
    version: detectVersion(root, options.version),
    license: ownership.license,
    status: normalizeStatus(options.status ?? ownership.status),
    updated_at: resolveUpdatedAt(root, options.updatedAt, previousUpdatedAt),
    tags: parseTagsFrom(options.tags, readme) ?? [],
  };
  if (description) metadata.description = description;
  if (ownership.evidence.lead) metadata.lead = ownership.evidence.lead;

  const source = buildSource(root, metadata.updated_at, ownership.evidence.file, ownership.evidence.sha256);

  const summary = resolveSummary(readme, description, collected.explicitSummary, title);
  const document: ArodDocument = {
    schema_version: AR_OD_SCHEMA_VERSION,
    metadata,
    executive_summary: summary,
    chapters,
    ...(source ? { source } : {}),
  };

  const validation = validateArod(document);
  if (!validation.ok) {
    const details = validation.issues
      .slice(0, 25)
      .map((issue) => `  - ${issue.path}: ${issue.message}`)
      .join('\n');
    throw new CompilerError(
      'E_SCHEMA_INVALID',
      `Compiled manifest failed strict validation (${validation.issues.length} issue(s)):\n${details}`,
    );
  }

  const json = serializeArod(document);
  assertWithinSizeLimit(json);

  return {
    document,
    json,
    hash: sha256Hex(json),
    bytes: byteLength(json),
    warnings: [...context.warnings, ...resolvedOwnership.warnings],
    outputPath: existingPath,
  };
}

function resolvePath(candidate: string): string {
  return isAbsolute(candidate) ? candidate : resolve(process.cwd(), candidate);
}

/**
 * Builds the deterministic provenance block. `docs_updated_at` reuses `metadata.updated_at`
 * (already documentation-scoped) and `docs_ref` pins the commit those bytes came from, so
 * the block only moves when the documentation moves.
 */
function buildSource(
  root: string,
  docsUpdatedAt: string,
  ownershipPath: string | null,
  ownershipSha256: string | null,
): SourceProvenance | null {
  const source: SourceProvenance = { docs_updated_at: docsUpdatedAt };

  const commit = gitLastCommitTouching(root, DOC_SOURCE_PATHS);
  if (commit) source.docs_ref = commit.sha;

  if (ownershipPath && ownershipSha256) {
    source.ownership = { path: ownershipPath, sha256: ownershipSha256 };
  }

  return Object.keys(source).length > 0 ? source : null;
}

function collectSources(
  root: string,
  readme: string,
  title: string,
  context: MarkdownContext,
): { sources: MarkdownSource[]; explicitSummary?: string } {
  const sources: MarkdownSource[] = [];
  let explicitSummary: string | undefined;

  const docsFile = join(root, 'DOCS.md');
  if (fileExists(docsFile)) {
    const raw = readTextFile(docsFile);
    explicitSummary = extractSummaryLine(raw);
    sources.push({ path: 'DOCS.md', markdown: stripMetadataLines(raw), fallbackTitle: title });
  }

  const docsDir = join(root, 'docs');
  if (fileExists(docsDir)) {
    for (const absolute of listDocsMarkdown(root)) {
      const repoPath = relative(root, absolute).split('\\').join('/');
      const raw = readTextFile(absolute);
      explicitSummary = explicitSummary ?? extractSummaryLine(raw);
      const category = categoryFromPath(repoPath);
      sources.push({
        path: repoPath,
        markdown: stripMetadataLines(raw),
        fallbackTitle: titleFromFilename(repoPath),
        ...(category ? { category } : {}),
      });
    }
  }

  if (sources.length === 0) {
    context.warnings.push('No DOCS.md or docs/*.md found; compiling README.md as the only source.');
    sources.push(readmeSource(stripMetadataLines(readme), title));
  }

  return explicitSummary ? { sources, explicitSummary } : { sources };
}

function extractSummaryLine(markdown: string): string | undefined {
  const match = /^>\s*\*\*Summary:\*\*\s*(?<summary>.+)$/m.exec(stripFencedCode(markdown));
  const summary = match?.groups?.summary?.trim();
  return summary && summary.length > 0 ? summary.slice(0, 4000) : undefined;
}

function resolveSummary(
  readme: string,
  description: string | undefined,
  docsSummary: string | undefined,
  title: string,
): string {
  const explicit = extractSummaryLine(readme);
  if (explicit) return explicit;

  if (docsSummary) return docsSummary;
  if (description) return description;

  return `Technical documentation for ${title}.`;
}

function titleFromFilename(repoPath: string): string {
  const name = basename(repoPath, extname(repoPath)).replace(/^\d+[-_ ]*/, '');
  return name
    .split(/[-_]+/)
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function categoryFromPath(repoPath: string): string | undefined {
  const directory = dirname(repoPath);
  if (directory === '.' || directory === 'docs') return undefined;
  const segment = directory.replace(/^docs[/\\]?/, '').split(/[/\\]/)[0];
  if (!segment) return undefined;
  return segment
    .split(/[-_]+/)
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function safeReadJson(path: string): unknown {
  try {
    return JSON.parse(readTextFile(path));
  } catch {
    return undefined;
  }
}

function readPreviousUpdatedAt(path: string): string | undefined {
  const parsed = safeReadJson(path);
  if (typeof parsed !== 'object' || parsed === null) return undefined;
  const metadata = (parsed as { metadata?: unknown }).metadata;
  if (typeof metadata !== 'object' || metadata === null) return undefined;
  const updatedAt = (metadata as { updated_at?: unknown }).updated_at;
  return typeof updatedAt === 'string' ? updatedAt : undefined;
}

function parseTagsFrom(explicit: string | undefined, readme: string): string[] | undefined {
  if (explicit !== undefined) return parseTagList(explicit);
  return parseTags(readme);
}
