/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { compileRepository } from '../src/core/compile.js';
import { sha256Hex } from '../src/core/hash.js';
import { CompilerError } from '../src/core/errors.js';

const FIXTURE = resolve(import.meta.dirname, 'fixtures/repo');

function makeWorkspace(): string {
  const directory = mkdtempSync(resolve(tmpdir(), 'opendocs-compiler-'));
  cpSync(FIXTURE, directory, { recursive: true });
  return directory;
}

const workspace = makeWorkspace();

afterAll(() => {
  rmSync(workspace, { recursive: true, force: true });
});

const baseOptions = {
  root: workspace,
  outFile: 'alri-opendocs.arod',
  ref: 'deadbeef',
  updatedAt: '2026-12-10T12:00:00Z',
  repository: 'alri-example-sdk',
} as const;

describe('compileRepository', () => {
  it('produces a validated, deterministic manifest', () => {
    const first = compileRepository(baseOptions);
    const second = compileRepository(baseOptions);

    expect(first.json).toBe(second.json);
    expect(first.hash).toBe(second.hash);
    expect(first.hash).toBe(sha256Hex(first.json));
    expect(first.document.schema_version).toBe('1.1.0');
  });

  it('extracts ownership, version, tags and summary', () => {
    const { document } = compileRepository(baseOptions);
    expect(document.metadata).toMatchObject({
      repository: 'alri-example-sdk',
      title: 'ALRI Example SDK',
      division: 'ALRI Development',
      team: 'Core Infrastructure',
      version: '1.2.0',
      license: 'ARGLP',
      status: 'stable',
      tags: ['sdk', 'ipc', 'c11'],
    });
    expect(document.executive_summary).toContain('Example SDK provides a deterministic C11 IPC binding layer');
    expect(document.metadata.description).toContain('zero-copy IPC surface');
  });

  it('compiles DOCS.md and docs into ordered chapters', () => {
    const { document } = compileRepository(baseOptions);
    expect(document.chapters.map((chapter) => chapter.title)).toEqual([
      'Example SDK Technical Manual',
      'Architecture',
    ]);
    expect(document.chapters[1].sections[0].blocks[0]).toEqual({
      type: 'paragraph',
      text: 'The pipeline converts GitHub events into strict typed blocks.',
    });
  });

  it('pins GitHub URLs to the requested ref', () => {
    const { json } = compileRepository(baseOptions);
    expect(json).toContain('https://raw.githubusercontent.com/alrigroup/alri-example-sdk/deadbeef/');
    expect(json).toContain('https://github.com/alrigroup/alri-example-sdk/blob/deadbeef/src/arwe_server.c#L10-L20');
  });

  it('fails closed when neither the record nor the README header exists', () => {
    const brokenRoot = makeWorkspace();
    try {
      rmSync(resolve(brokenRoot, 'alri-responsibility.arord'));
      writeFileSync(resolve(brokenRoot, 'README.md'), '# Title\n\nNo ownership.\n', 'utf8');
      expect(() => compileRepository({ ...baseOptions, root: brokenRoot })).toThrowError(CompilerError);
    } finally {
      rmSync(brokenRoot, { recursive: true, force: true });
    }
  });

  it('rejects divisions outside the canonical registry declared in the record', () => {
    const brokenRoot = makeWorkspace();
    try {
      const path = resolve(brokenRoot, 'alri-responsibility.arord');
      const record = readFileSync(path, 'utf8').replace('ALRI Development', 'ALRI Developmnet');
      writeFileSync(path, record, 'utf8');
      try {
        compileRepository({ ...baseOptions, root: brokenRoot });
        throw new Error('expected failure');
      } catch (error) {
        expect((error as CompilerError).code).toBe('E_ARORD_DIVISION');
      }
    } finally {
      rmSync(brokenRoot, { recursive: true, force: true });
    }
  });

  it('prefers the record over a conflicting README header', () => {
    const conflictedRoot = makeWorkspace();
    try {
      const path = resolve(conflictedRoot, 'README.md');
      const readme = readFileSync(path, 'utf8').replace('ALRI Development', 'ALRI Games');
      writeFileSync(path, readme, 'utf8');
      const { document } = compileRepository({ ...baseOptions, root: conflictedRoot });
      expect(document.metadata.division).toBe('ALRI Development');
      expect(document.metadata.team).toBe('Core Infrastructure');
    } finally {
      rmSync(conflictedRoot, { recursive: true, force: true });
    }
  });

  it('records provenance and the ownership digest in the manifest', () => {
    const { document, json } = compileRepository(baseOptions);
    const recordPath = resolve(workspace, 'alri-responsibility.arord');

    expect(document.metadata.lead).toBe('alri-lead');
    expect(document.source).toMatchObject({
      docs_updated_at: '2026-12-10T12:00:00.000Z',
      ownership: {
        path: 'alri-responsibility.arord',
        sha256: sha256Hex(readFileSync(recordPath, 'utf8')),
      },
    });
    expect(JSON.parse(json).source.ownership.sha256).toHaveLength(64);
  });
});
