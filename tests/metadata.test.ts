/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { describe, expect, it } from 'vitest';
import { CompilerError } from '../src/core/errors.js';
import {
  detectVersion,
  parseDescription,
  parseOwnership,
  parseTagList,
  parseTitle,
} from '../src/core/metadata.js';
import { resolve } from 'node:path';

const FIXTURE = resolve(import.meta.dirname, 'fixtures/repo');

describe('ownership header', () => {
  it('parses the canonical header', () => {
    const readme = '# Title\n\n> **Division:** ALRI Development | **Maintainer Team:** Core Infrastructure | **License:** ARGLP\n';
    expect(parseOwnership(readme)).toEqual({
      division: 'ALRI Development',
      team: 'Core Infrastructure',
      license: 'ARGLP',
    });
  });

  it('normalizes case-insensitive division names to the canonical spelling', () => {
    const readme = '> **Division:** alri games | **Maintainer Team:** Gameplay | **License:** ARGNL';
    expect(parseOwnership(readme).division).toBe('ALRI Games');
  });

  it('accepts explicit overrides when the header is absent', () => {
    const readme = '# Title\n\nNo ownership header yet.';
    expect(
      parseOwnership(readme, {
        division: 'ALRI Games',
        team: 'Gameplay',
        license: 'argnl',
      }),
    ).toEqual({ division: 'ALRI Games', team: 'Gameplay', license: 'ARGNL' });
  });

  it('prefers the header over conflicting overrides', () => {
    const readme = '> **Division:** ALRI Development | **Maintainer Team:** Core | **License:** ARGLP';
    expect(parseOwnership(readme, { division: 'ALRI Games', team: 'Other', license: 'ARGLR' })).toEqual({
      division: 'ALRI Development',
      team: 'Core',
      license: 'ARGLP',
    });
  });

  it('fails closed when the header is missing', () => {
    expect(() => parseOwnership('# Title\n\nNo ownership here.')).toThrowError(CompilerError);
    try {
      parseOwnership('# Title');
    } catch (error) {
      expect((error as CompilerError).code).toBe('E_OWNERSHIP_MISSING');
    }
  });

  it('rejects divisions outside the canonical registry', () => {
    const readme = '> **Division:** ALRI Developmnet | **Maintainer Team:** Core | **License:** ARGLP';
    try {
      parseOwnership(readme);
      throw new Error('expected failure');
    } catch (error) {
      expect((error as CompilerError).code).toBe('E_DIVISION_UNKNOWN');
    }
  });

  it('rejects licenses outside the ARGL family', () => {
    const readme = '> **Division:** ALRI Development | **Maintainer Team:** Core | **License:** MIT';
    try {
      parseOwnership(readme);
      throw new Error('expected failure');
    } catch (error) {
      expect((error as CompilerError).code).toBe('E_LICENSE_INVALID');
    }
  });

  it('ignores ownership headers and titles that live inside fenced code blocks', () => {
    const readme = [
      '# Real Project',
      '',
      '```markdown',
      '> **Division:** ALRI Games | **Maintainer Team:** Fake | **License:** ARGNL',
      '# Fake Title',
      '```',
    ].join('\n');

    expect(() => parseOwnership(readme)).toThrowError(CompilerError);
    expect(parseTitle(readme, 'fallback')).toBe('Real Project');
  });

  it('falls back to the HTML h1 used by the README standard', () => {
    const readme = '<h1 align="center">opendocs-compiler</h1>\n';
    expect(parseTitle(readme, 'fallback')).toBe('opendocs-compiler');
  });
});

describe('readme extraction', () => {
  const readme = [
    '# ALRI Example SDK',
    '',
    '> **Division:** ALRI Development | **Maintainer Team:** Core | **License:** ARGLP',
    '',
    'The **Example** SDK exposes a `zero-copy` surface for [ALRIOS](https://github.com/alrigroup/alrios).',
    '',
    '## Next',
  ].join('\n');

  it('extracts the title', () => {
    expect(parseTitle(readme, 'fallback')).toBe('ALRI Example SDK');
  });

  it('extracts and flattens the description', () => {
    expect(parseDescription(readme)).toBe(
      'The Example SDK exposes a zero-copy surface for ALRIOS.',
    );
  });

  it('parses a comma separated tag list', () => {
    expect(parseTagList('SDK, IPC, C11,  zero-copy ')).toEqual(['sdk', 'ipc', 'c11', 'zero-copy']);
  });

  it('reads the version from package.json', () => {
    expect(detectVersion(FIXTURE)).toBe('1.2.0');
  });

  it('accepts a semver override and rejects garbage', () => {
    expect(detectVersion(FIXTURE, 'v2.0.0-rc.1')).toBe('2.0.0-rc.1');
    expect(() => detectVersion(FIXTURE, 'not-a-version')).toThrowError(CompilerError);
  });
});
