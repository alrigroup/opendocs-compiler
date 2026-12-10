/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { CompilerError } from './errors.js';

/** Resolves `candidate` inside `root` and rejects path traversal. */
export function resolveInside(root: string, candidate: string): string {
  const absoluteRoot = resolve(root);
  const absolute = resolve(absoluteRoot, candidate);
  const rel = relative(absoluteRoot, absolute);
  if (rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) {
    throw new CompilerError('E_PATH_TRAVERSAL', `Path escapes repository root: ${candidate}`);
  }
  return absolute;
}

export function readTextFile(path: string): string {
  return readFileSync(path, 'utf8');
}

export function fileExists(path: string): boolean {
  return existsSync(path);
}

export function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Writes a file via temp + rename so readers never observe a partial document. */
export function writeFileAtomic(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.tmp-${process.pid}`;
  writeFileSync(temp, content, 'utf8');
  renameSync(temp, path);
}

/**
 * Lists Markdown files under `docs/` in deterministic order.
 * Segments are ordered by leading number (`01-` before `02-`), then lexicographically.
 */
export function listDocsMarkdown(root: string): string[] {
  const docsRoot = join(root, 'docs');
  if (!isDirectory(docsRoot)) return [];

  const found: string[] = [];
  const walk = (directory: string): void => {
    const entries = readdirSync(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        found.push(full);
      }
    }
  };
  walk(docsRoot);

  return found.sort((a, b) => compareDocPaths(relative(docsRoot, a), relative(docsRoot, b)));
}

function numberedPrefix(value: string): number | null {
  const match = /^(\d+)[-_ ]/.exec(value);
  return match ? Number.parseInt(match[1], 10) : null;
}

function compareDocPaths(a: string, b: string): number {
  const left = a.split(sep);
  const right = b.split(sep);
  const length = Math.max(left.length, right.length);

  for (let index = 0; index < length; index += 1) {
    const l = left[index];
    const r = right[index];
    if (l === undefined) return -1;
    if (r === undefined) return 1;
    if (l === r) continue;

    const ln = numberedPrefix(l);
    const rn = numberedPrefix(r);
    if (ln !== null && rn !== null && ln !== rn) return ln - rn;
    return l.localeCompare(r, 'en');
  }
  return 0;
}
