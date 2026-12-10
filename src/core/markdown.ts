/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { extname, posix } from 'node:path';
import type {
  Blockquote,
  Code,
  Heading,
  Image,
  InlineCode,
  Link,
  List,
  ListItem,
  Paragraph,
  PhrasingContent,
  Root,
  RootContent,
  Table,
  Text,
} from 'mdast';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { CompilerError } from './errors.js';
import { fileExists, isDirectory, resolveInside } from './fsx.js';
import { sha256Hex } from './hash.js';
import { uniqueSlug } from './slug.js';
import type { Block, CalloutVariant, Chapter, HttpMethod, Section } from './types.js';
import type { ProjectIdentity } from './metadata.js';

const SAFE_IMAGE_EXTENSIONS = new Set(['.png', '.webp', '.jpg', '.jpeg', '.gif', '.svg']);
const ALLOWED_IMAGE_HOSTS = new Set(['raw.githubusercontent.com', 'cdn.alrigroup.com']);
const CALLOUT_VARIANTS: Record<string, CalloutVariant> = {
  NOTE: 'note',
  TIP: 'tip',
  IMPORTANT: 'note',
  WARNING: 'warning',
  CAUTION: 'caution',
};
const HTTP_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

export interface MarkdownSource {
  /** Repo-relative POSIX path (e.g. `DOCS.md`, `docs/01-architecture.md`). */
  path: string;
  markdown: string;
  /** Chapter title used when the file has no H1. */
  fallbackTitle: string;
  category?: string;
}

export interface MarkdownContext {
  root: string;
  repo: ProjectIdentity;
  ref: string;
  warnings: string[];
}

const processor = unified().use(remarkParse).use(remarkGfm);

/** Parses Markdown into strict chapters/sections/blocks. Raw HTML is never trusted. */
export function markdownToChapters(sources: MarkdownSource[], context: MarkdownContext): Chapter[] {
  const chapters: Chapter[] = [];
  const usedChapterIds = new Set<string>();
  const usedSectionIds = new Set<string>();

  for (const source of sources) {
    const tree = processor.parse(source.markdown) as Root;
    const produced = sourceToChapters(tree, source, context);
    for (const chapter of produced) {
      chapter.id = uniqueSlug(chapter.title, usedChapterIds);
      chapter.order = chapters.length + 1;
      for (const section of chapter.sections) {
        section.id = uniqueSlug(section.title, usedSectionIds);
      }
      chapter.sections.forEach((section, index) => {
        section.order = index + 1;
      });
      chapters.push(chapter);
    }
  }

  if (chapters.length === 0) {
    throw new CompilerError('E_EMPTY_DOCUMENT', 'No chapters could be produced from the Markdown sources.');
  }
  return chapters;
}

function sourceToChapters(tree: Root, source: MarkdownSource, context: MarkdownContext): Chapter[] {
  const chapters: Chapter[] = [];
  let currentChapter: Chapter | null = null;
  let currentSection: Section | null = null;
  let sawH1 = false;

  const startChapter = (title: string, category?: string): void => {
    currentChapter = { id: '', order: 0, title: trimTitle(title), sections: [] };
    if (category) currentChapter.category = category;
    chapters.push(currentChapter);
    currentSection = null;
  };

  const startSection = (title: string): void => {
    if (!currentChapter) startChapter(source.fallbackTitle, source.category);
    currentSection = {
      id: '',
      order: 0,
      title: trimTitle(title),
      blocks: [],
    };
    currentChapter!.sections.push(currentSection);
  };

  const ensureSection = (): Section => {
    if (!currentSection) startSection('Overview');
    return currentSection!;
  };

  for (const node of tree.children) {
    if (node.type === 'heading' && node.depth === 1) {
      startChapter(inlineText(node.children));
      sawH1 = true;
      continue;
    }
    if (node.type === 'heading' && node.depth === 2) {
      startSection(inlineText(node.children));
      continue;
    }

    const blocks = nodeToBlocks(node, source, context);
    if (blocks.length > 0) {
      ensureSection().blocks.push(...blocks);
    }
  }

  if (!sawH1 && chapters.length === 0) {
    startChapter(source.fallbackTitle, source.category);
  }

  for (const chapter of chapters) {
    chapter.sections = chapter.sections.filter((section) => section.title.length > 0);
    if (chapter.sections.length === 0) {
      chapter.sections.push({ id: '', order: 1, title: 'Overview', blocks: [] });
    }
  }

  return chapters;
}

function nodeToBlocks(node: RootContent, source: MarkdownSource, context: MarkdownContext): Block[] {
  switch (node.type) {
    case 'heading':
      return [headingBlock(node)];
    case 'paragraph':
      return paragraphBlocks(node, source, context);
    case 'code':
      return [codeBlock(node)];
    case 'blockquote':
      return blockquoteBlocks(node);
    case 'list':
      return [listBlock(node)];
    case 'table':
      return tableBlocks(node);
    case 'thematicBreak':
      return [{ type: 'divider' }];
    case 'image':
      return imageBlocks(node, source, context);
    case 'html':
      context.warnings.push(`${source.path}: raw HTML block ignored (${sha256Hex(node.value).slice(0, 8)})`);
      return [];
    case 'definition':
    case 'footnoteDefinition':
      return [];
    default:
      return [];
  }
}

function headingBlock(node: Heading): Block {
  return { type: 'heading', level: Math.max(1, Math.min(6, node.depth)), text: trimTitle(inlineText(node.children)) };
}

/** Badge rows (`[![alt](badge)](link)`) carry no documentation value. */
function isBadgeParagraph(node: Paragraph): boolean {
  const images = node.children.filter((child) => child.type === 'image').length;
  const linkedImages = node.children.filter(
    (child) => child.type === 'link' && child.children.some((inner) => inner.type === 'image'),
  ).length;

  if (linkedImages > 0) return true;
  if (images >= 2) return true;
  if (images === 1 && node.children.length === 1) return false;
  return images === 1 && node.children.some((child) => child.type === 'text' && child.value.trim().length === 0);
}

function paragraphBlocks(node: Paragraph, source: MarkdownSource, context: MarkdownContext): Block[] {
  if (isBadgeParagraph(node)) return [];

  const images = node.children.filter((child): child is Image => child.type === 'image');
  if (node.children.length === 1 && images.length === 1) {
    return imageBlocks(images[0], source, context);
  }

  const text = trimText(inlineText(node.children));
  if (text.length === 0) return [];

  const sourceRef = detectSourceReference(node, source, context);
  if (sourceRef) return [sourceRef];

  const endpoint = detectApiEndpoint(text);
  if (endpoint) return [endpoint];

  return [{ type: 'paragraph', text }];
}

function blockquoteBlocks(node: Blockquote): Block[] {
  const first = node.children.find((child): child is Paragraph => child.type === 'paragraph');
  if (!first) return [];

  const rawText = node.children
    .map((child) => (child.type === 'paragraph' ? inlineText(child.children) : ''))
    .filter((value) => value.trim().length > 0)
    .join('\n\n');

  if (rawText.trim().length === 0) return [];

  const marker = /^\[!(?<kind>[A-Z]+)\][ \t]*(?<title>[^\n]*)/.exec(rawText);
  if (!marker?.groups) {
    return [{ type: 'callout', variant: 'note', text: trimText(rawText) }];
  }

  const variant = CALLOUT_VARIANTS[marker.groups.kind] ?? 'note';
  const title = marker.groups.title.trim();
  const body = trimText(rawText.slice(marker[0].length));

  if (title.length > 0 && body.length > 0) {
    return [{ type: 'callout', variant, title: trimTitle(title), text: body }];
  }

  const fallback = body.length > 0 ? body : title;
  // An alert marker with no prose (e.g. "> [!CAUTION]" followed only by headings) is dropped.
  if (fallback.length === 0) return [];
  return [{ type: 'callout', variant, text: fallback }];
}

function codeBlock(node: Code): Block {
  const meta = node.meta ?? '';
  const filename = extractMetaFilename(meta);
  const language = (node.lang ?? '').toLowerCase().replace(/[^a-z0-9+#._-]/g, '').slice(0, 32);

  const block: Block = { type: 'code', language, code: node.value };
  if (filename) return { ...block, filename };
  return block;
}

function listBlock(node: List): Block {
  const items: string[] = [];
  for (const item of node.children) {
    items.push(...flattenListItem(item, 0));
  }
  const cleaned = items.map(trimText).filter((value) => value.length > 0);
  if (cleaned.length === 0) {
    return { type: 'list', ordered: Boolean(node.ordered), items: [] };
  }
  return { type: 'list', ordered: Boolean(node.ordered), items: cleaned };
}

function flattenListItem(item: ListItem, depth: number): string[] {
  const texts: string[] = [];
  const prefix = depth > 0 ? `${'  '.repeat(depth)}– ` : '';

  for (const child of item.children) {
    if (child.type === 'paragraph') {
      texts.push(`${prefix}${trimText(inlineText(child.children))}`);
    } else if (child.type === 'list') {
      for (const nested of child.children) {
        texts.push(...flattenListItem(nested, depth + 1));
      }
    }
  }
  return texts;
}

function tableBlocks(node: Table): Block[] {
  const headers = (node.children[0]?.children ?? []).map((cell) => trimText(inlineText(cell.children)));
  const rows = node.children.slice(1).map((row) => {
    const cells = row.children.map((cell) => trimText(inlineText(cell.children)));
    while (cells.length < headers.length) cells.push('');
    return cells.slice(0, headers.length);
  });

  if (headers.length === 0 || headers.some((header) => header.length === 0)) {
    const flattened = rows.map((row) => row.join(' | ')).join('\n');
    return flattened.trim().length > 0 ? [{ type: 'paragraph', text: flattened }] : [];
  }
  return [{ type: 'table', headers, rows }];
}

function imageBlocks(node: Image, source: MarkdownSource, context: MarkdownContext): Block[] {
  const resolved = resolveImageUrl(node.url, source.path, context);
  if (!resolved) return [];

  const alt = trimText(node.alt ?? '').slice(0, 300);
  return [{ type: 'image', src: resolved, alt }];
}

function resolveImageUrl(rawSrc: string, sourcePath: string, context: MarkdownContext): string | null {
  const src = rawSrc.trim();
  if (src.length === 0) return null;

  if (/^https?:\/\//i.test(src)) {
    let url: URL;
    try {
      url = new URL(src);
    } catch {
      context.warnings.push(`${sourcePath}: invalid image URL ignored (${src.slice(0, 80)})`);
      return null;
    }
    if (url.protocol !== 'https:') {
      context.warnings.push(`${sourcePath}: non-HTTPS image ignored (${url.protocol})`);
      return null;
    }
    if (!ALLOWED_IMAGE_HOSTS.has(url.hostname)) {
      context.warnings.push(`${sourcePath}: image host not allowed (${url.hostname})`);
      return null;
    }
    if (!SAFE_IMAGE_EXTENSIONS.has(extname(url.pathname).toLowerCase())) {
      context.warnings.push(`${sourcePath}: image extension rejected (${url.pathname})`);
      return null;
    }
    return url.toString();
  }

  if (/^[a-z][a-z0-9+.-]*:/i.test(src)) {
    context.warnings.push(`${sourcePath}: non-HTTP image scheme ignored`);
    return null;
  }

  const relativePath = posix.normalize(posix.join(posix.dirname(sourcePath), src.split('#')[0]));
  if (relativePath.startsWith('../') || relativePath.startsWith('/')) {
    context.warnings.push(`${sourcePath}: image path escapes repository (${src})`);
    return null;
  }
  if (!SAFE_IMAGE_EXTENSIONS.has(extname(relativePath).toLowerCase())) {
    context.warnings.push(`${sourcePath}: image extension rejected (${relativePath})`);
    return null;
  }

  const absolute = resolveInside(context.root, relativePath);
  if (!fileExists(absolute)) {
    context.warnings.push(`${sourcePath}: image not found (${relativePath})`);
    return null;
  }

  return `https://raw.githubusercontent.com/${context.repo.owner}/${context.repo.name}/${context.ref}/${encodeRepoPath(relativePath)}`;
}

function detectSourceReference(
  node: Paragraph,
  source: MarkdownSource,
  context: MarkdownContext,
): Block | null {
  const links = node.children.filter((child): child is Link => child.type === 'link');
  const codeSpans = node.children.filter((child): child is InlineCode => child.type === 'inlineCode');

  const candidates: Array<{ target: string; label?: string }> = [];
  for (const link of links) {
    if (link.url && !/^[a-z][a-z0-9+.-]*:/i.test(link.url) && link.url !== '#') {
      candidates.push({ target: link.url, label: inlineText(link.children) });
    }
  }
  for (const span of codeSpans) {
    const marker = /^@source:(?<target>\S+)$/.exec(span.value.trim());
    if (marker?.groups) candidates.push({ target: marker.groups.target });
  }

  for (const candidate of candidates) {
    const parsed = parseSourceTarget(candidate.target);
    if (!parsed) continue;

    const absolute = resolveInside(context.root, parsed.file);
    if (!fileExists(absolute)) {
      context.warnings.push(`${source.path}: source reference target not found (${parsed.file})`);
      continue;
    }

    const isDir = isDirectory(absolute);
    const label = candidate.label?.trim() || `${parsed.file}${formatLineRange(parsed)}`;
    return {
      type: 'source_ref',
      label: label.slice(0, 160),
      file: parsed.file,
      ...(parsed.lineStart ? { line_start: parsed.lineStart } : {}),
      ...(parsed.lineStart && parsed.lineEnd ? { line_end: parsed.lineEnd } : {}),
      github_url: buildGithubUrl(context.repo, context.ref, parsed.file, isDir, parsed.lineStart, parsed.lineEnd),
    };
  }

  return null;
}

interface ParsedSourceTarget {
  file: string;
  lineStart?: number;
  lineEnd?: number;
}

function parseSourceTarget(target: string): ParsedSourceTarget | null {
  const trimmed = target.trim().replace(/^\.\//, '');
  if (trimmed.length === 0) return null;

  const match = /^(?<file>[^#]+?)(?:#L(?<start>\d+)(?:-L?(?<end>\d+))?)?$/.exec(trimmed);
  if (!match?.groups) return null;

  const file = posix.normalize(match.groups.file);
  if (file.startsWith('..') || file.startsWith('/')) return null;
  if (!file.includes('/') && !/\.[a-zA-Z0-9]+$/.test(file)) return null;

  const parsed: ParsedSourceTarget = { file };
  if (match.groups.start) {
    parsed.lineStart = Number.parseInt(match.groups.start, 10);
    if (match.groups.end) parsed.lineEnd = Number.parseInt(match.groups.end, 10);
  }
  return parsed;
}

function buildGithubUrl(
  repo: ProjectIdentity,
  ref: string,
  file: string,
  isDir: boolean,
  lineStart?: number,
  lineEnd?: number,
): string {
  const kind = isDir ? 'tree' : 'blob';
  const base = `https://github.com/${repo.owner}/${repo.name}/${kind}/${ref}/${encodeRepoPath(file)}`;
  if (!lineStart) return base;
  if (lineEnd && lineEnd !== lineStart) return `${base}#L${lineStart}-L${lineEnd}`;
  return `${base}#L${lineStart}`;
}

function detectApiEndpoint(text: string): Block | null {
  if (text.length > 300) return null;
  const match = /^(?<method>GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(?<path>\/\S*)\s*[-–—:]?\s*(?<description>.*)$/.exec(
    text,
  );
  if (!match?.groups) return null;

  const method = match.groups.method as HttpMethod;
  if (!HTTP_METHODS.includes(method)) return null;

  const path = match.groups.path.replace(/[`.,;]$/, '');
  if (!path.startsWith('/') || /\s/.test(path)) return null;

  const block: Block = { type: 'api_endpoint', method, path };
  const description = match.groups.description.trim();
  if (description.length > 0) return { ...block, description: description.slice(0, 1000) };
  return block;
}

function inlineText(nodes: PhrasingContent[]): string {
  let output = '';
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
        output += (node as Text).value;
        break;
      case 'inlineCode':
        output += node.value;
        break;
      case 'strong':
      case 'emphasis':
      case 'delete':
      case 'link':
      case 'linkReference':
        output += inlineText(node.children as PhrasingContent[]);
        break;
      case 'image':
        output += node.alt ?? '';
        break;
      case 'imageReference':
        output += node.alt ?? '';
        break;
      case 'break':
        output += ' ';
        break;
      case 'footnoteReference':
        break;
      default:
        break;
    }
  }
  return output;
}

function trimText(value: string): string {
  return value.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, ' ').trim();
}

function trimTitle(value: string): string {
  return trimText(value).slice(0, 160);
}

function extractMetaFilename(meta: string): string | undefined {
  const quoted = /(?:title|file|filename)=["'](?<name>[^"']+)["']/.exec(meta);
  if (quoted?.groups?.name) return quoted.groups.name.slice(0, 200);

  const bare = /(?<name>[A-Za-z0-9_./-]+\.[A-Za-z0-9]+)/.exec(meta);
  return bare?.groups?.name?.slice(0, 200);
}

function formatLineRange(target: ParsedSourceTarget): string {
  if (!target.lineStart) return '';
  if (target.lineEnd && target.lineEnd !== target.lineStart) return `:${target.lineStart}-${target.lineEnd}`;
  return `:${target.lineStart}`;
}

function encodeRepoPath(path: string): string {
  return path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

/** Builds the README-only source used when DOCS.md is absent. */
export function readmeSource(markdown: string, title: string): MarkdownSource {
  return { path: 'README.md', markdown, fallbackTitle: title };
}

const METADATA_LINE =
  /^>\s*\*\*(?:Division|Maintainer Team|Team|License|Tags|Summary|Status):\*\*/;

/**
 * Removes ownership/summary/tag metadata lines before Markdown parsing:
 * they are inputs to `metadata`, not documentation content. Fenced code is
 * preserved untouched so examples remain visible.
 */
export function stripMetadataLines(markdown: string): string {
  let fence: string | null = null;
  const output: string[] = [];

  for (const line of markdown.split(/\r?\n/)) {
    const trimmed = line.trim();
    const opener = /^(`{3,}|~{3,})/.exec(trimmed);

    if (fence === null && opener) {
      fence = opener[1][0];
      output.push(line);
      continue;
    }
    if (fence !== null) {
      if (opener && opener[1][0] === fence) fence = null;
      output.push(line);
      continue;
    }
    if (METADATA_LINE.test(trimmed)) {
      output.push('');
      continue;
    }
    output.push(line);
  }
  return output.join('\n');
}
