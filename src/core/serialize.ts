/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { CompilerError } from './errors.js';
import type { ArodDocument, Block, Chapter, Metadata, Section, SourceProvenance } from './types.js';

/** Hard ceiling enforced by both the worker and the browser client. */
export const MAX_AROD_BYTES = 5 * 1024 * 1024;

/**
 * Serializes the document with a fixed key order and 2-space indentation,
 * so the SHA-256 is byte-for-byte reproducible across machines.
 */
export function serializeArod(document: ArodDocument): string {
  const ordered = orderDocument(document);
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

export function byteLength(value: string): number {
  return Buffer.byteLength(value, 'utf8');
}

export function assertWithinSizeLimit(value: string): void {
  const size = byteLength(value);
  if (size > MAX_AROD_BYTES) {
    throw new CompilerError(
      'E_DOCUMENT_TOO_LARGE',
      `Compiled manifest is ${size} bytes, exceeding the ${MAX_AROD_BYTES} byte limit.`,
      'Split the documentation into fewer blocks or move large images out of the manifest.',
    );
  }
}

function orderDocument(document: ArodDocument): ArodDocument {
  const ordered: ArodDocument = {
    schema_version: document.schema_version,
    metadata: orderMetadata(document.metadata),
    executive_summary: document.executive_summary,
    chapters: document.chapters.map(orderChapter),
  };
  if (document.source !== undefined) ordered.source = orderSource(document.source);
  return ordered;
}

function orderSource(source: SourceProvenance): SourceProvenance {
  const ordered: SourceProvenance = {};
  if (source.docs_ref !== undefined) ordered.docs_ref = source.docs_ref;
  if (source.docs_updated_at !== undefined) ordered.docs_updated_at = source.docs_updated_at;
  if (source.ownership !== undefined) {
    ordered.ownership = { path: source.ownership.path, sha256: source.ownership.sha256 };
  }
  return ordered;
}

function orderMetadata(metadata: Metadata): Metadata {
  const ordered: Metadata = {
    repository: metadata.repository,
    title: metadata.title,
    division: metadata.division,
    team: metadata.team,
    version: metadata.version,
    license: metadata.license,
    status: metadata.status,
    updated_at: metadata.updated_at,
    tags: [...metadata.tags],
  };
  if (metadata.description !== undefined) ordered.description = metadata.description;
  if (metadata.lead !== undefined) ordered.lead = metadata.lead;
  return ordered;
}

function orderChapter(chapter: Chapter): Chapter {
  const ordered: Chapter = {
    id: chapter.id,
    order: chapter.order,
    title: chapter.title,
    sections: chapter.sections.map(orderSection),
  };
  if (chapter.category !== undefined) ordered.category = chapter.category;
  return ordered;
}

function orderSection(section: Section): Section {
  return {
    id: section.id,
    order: section.order,
    title: section.title,
    blocks: section.blocks.map(orderBlock),
  };
}

function orderBlock(block: Block): Block {
  switch (block.type) {
    case 'heading':
      return { type: 'heading', level: block.level, text: block.text };
    case 'paragraph':
      return { type: 'paragraph', text: block.text };
    case 'code': {
      const ordered: Block = { type: 'code', language: block.language, code: block.code };
      if (block.filename !== undefined) ordered.filename = block.filename;
      return ordered;
    }
    case 'callout': {
      const ordered: Block = { type: 'callout', variant: block.variant, text: block.text };
      if (block.title !== undefined) ordered.title = block.title;
      return ordered;
    }
    case 'table':
      return { type: 'table', headers: [...block.headers], rows: block.rows.map((row) => [...row]) };
    case 'list':
      return { type: 'list', ordered: block.ordered, items: [...block.items] };
    case 'api_endpoint': {
      const ordered: Block = { type: 'api_endpoint', method: block.method, path: block.path };
      if (block.description !== undefined) ordered.description = block.description;
      return ordered;
    }
    case 'source_ref': {
      const ordered: Block = {
        type: 'source_ref',
        label: block.label,
        file: block.file,
        github_url: block.github_url,
      };
      if (block.line_start !== undefined) ordered.line_start = block.line_start;
      if (block.line_end !== undefined) ordered.line_end = block.line_end;
      return ordered;
    }
    case 'image': {
      const ordered: Block = { type: 'image', src: block.src, alt: block.alt };
      if (block.caption !== undefined) ordered.caption = block.caption;
      return ordered;
    }
    case 'divider':
      return { type: 'divider' };
    default: {
      const exhaustive: never = block;
      return exhaustive;
    }
  }
}
