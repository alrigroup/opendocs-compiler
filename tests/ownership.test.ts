/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ARORD_FILENAME, parseArord } from '../src/core/arord.js';
import { sha256Hex } from '../src/core/hash.js';
import {
  applyReadmeHeader,
  renderCodeowners,
  renderReadmeHeader,
  resolveOwnership,
  writeOwnershipArtifacts,
} from '../src/core/ownership.js';

const RECORD_TEXT = `ALRI-OPEN-RESPONSIBILITY 1

repository: opendocs.web
company: ALRI Group
division: ALRI Development
license: ARGLR
team: core-infrastructure
team-name: Core Infrastructure
lead: @alexsander
maintainers: @alexsander
reviewers: @reviewer
`;

const RECORD = parseArord(RECORD_TEXT);
const HEADER =
  '> **Company:** ALRI Group | **Division:** ALRI Development | **Team:** Core Infrastructure | **Lead:** @alexsander | **License:** ARGLR';

const README_WITH_LEGACY_HEADER = `# Project

> **Division:** ALRI Development | **Maintainer Team:** Core Infrastructure | **License:** ARGLP
> **Tags:** a, b

Body.
`;

const README_WITH_TAGS_ONLY = `# Project

> **Tags:** a, b

Body.
`;

const README_WITHOUT_HEADER = `# Project

Overview text.

## Usage
`;

const directories: string[] = [];

function makeRoot(): string {
  const directory = mkdtempSync(join(tmpdir(), 'opendocs-ownership-'));
  directories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('resolveOwnership', () => {
  it('prefers the .arord record and binds it by digest', () => {
    const root = makeRoot();
    writeFileSync(join(root, ARORD_FILENAME), RECORD_TEXT);
    writeFileSync(join(root, 'README.md'), README_WITH_LEGACY_HEADER);

    const resolution = resolveOwnership({
      root,
      readme: README_WITH_LEGACY_HEADER,
      expectedRepository: 'opendocs.web',
    });

    expect(resolution.warnings).toEqual([]);
    expect(resolution.ownership).toMatchObject({
      division: 'ALRI Development',
      team: 'Core Infrastructure',
      license: 'ARGLR',
      evidence: {
        source: 'arord',
        file: ARORD_FILENAME,
        sha256: sha256Hex(RECORD_TEXT),
        lead: 'alexsander',
        teamSlug: 'core-infrastructure',
      },
    });
  });

  it('falls back to the legacy README header with a deprecation warning', () => {
    const root = makeRoot();
    const resolution = resolveOwnership({ root, readme: README_WITH_LEGACY_HEADER });

    expect(resolution.warnings[0]).toContain('deprecated');
    expect(resolution.ownership).toMatchObject({
      division: 'ALRI Development',
      team: 'Core Infrastructure',
      license: 'ARGLP',
      evidence: { source: 'readme', file: null, sha256: null, lead: null },
    });
  });

  it('fails closed when the header is missing too', () => {
    const root = makeRoot();
    expect(() =>
      resolveOwnership({ root, readme: '# Project\n\nNo ownership here.\n' }),
    ).toThrowError(/missing the mandatory ownership header/);
  });

  it('fails when an explicit record path does not exist', () => {
    const root = makeRoot();
    expect(() =>
      resolveOwnership({ root, readme: README_WITH_LEGACY_HEADER, ownershipPath: join(root, 'nope.arord') }),
    ).toThrowError(/Ownership record not found/);
  });
});

describe('derived artifacts', () => {
  it('renders a single canonical header line', () => {
    expect(renderReadmeHeader(RECORD)).toBe(HEADER);
  });

  it('replaces an existing ownership line in place', () => {
    const result = applyReadmeHeader(README_WITH_LEGACY_HEADER, HEADER);
    expect(result.changed).toBe(true);
    expect(result.readme.split('\n')[2]).toBe(HEADER);
    expect(result.readme).toContain('> **Tags:** a, b');
  });

  it('inserts before the tags line when there is no header yet', () => {
    const result = applyReadmeHeader(README_WITH_TAGS_ONLY, HEADER);
    const lines = result.readme.split('\n');
    expect(lines[2]).toBe(HEADER);
    expect(lines[3]).toBe('> **Tags:** a, b');
  });

  it('inserts before the first section when there is no header or tags', () => {
    const result = applyReadmeHeader(README_WITHOUT_HEADER, HEADER);
    expect(result.readme).toContain(`${HEADER}\n\n## Usage`);
  });

  it('is idempotent', () => {
    const first = applyReadmeHeader(README_WITH_LEGACY_HEADER, HEADER);
    const second = applyReadmeHeader(first.readme, HEADER);
    expect(second.changed).toBe(false);
    expect(second.readme).toBe(first.readme);
  });

  it('lists lead, maintainers and reviewers as code owners', () => {
    expect(renderCodeowners(RECORD)).toBe(
      [
        '# Generated from alri-responsibility.arord by opendocs-compiler.',
        '# Do not edit by hand: run `opendocs-compiler ownership write`.',
        '* @alexsander @reviewer',
        '',
      ].join('\n'),
    );
  });

  it('writes README and CODEOWNERS only when they change', () => {
    const root = makeRoot();
    writeFileSync(join(root, 'README.md'), README_WITH_LEGACY_HEADER);

    const first = writeOwnershipArtifacts({ root, record: RECORD });
    expect(first).toMatchObject({ readmeChanged: true, codeownersChanged: true });

    const second = writeOwnershipArtifacts({ root, record: RECORD });
    expect(second).toMatchObject({ readmeChanged: false, codeownersChanged: false });
  });

  it('reports drift without writing when write is false', () => {
    const root = makeRoot();
    writeFileSync(join(root, 'README.md'), README_WITH_LEGACY_HEADER);

    const result = writeOwnershipArtifacts({ root, record: RECORD, write: false });
    expect(result.readmeChanged).toBe(true);
    expect(result.codeownersChanged).toBe(true);
  });
});
