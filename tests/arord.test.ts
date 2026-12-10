/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { describe, expect, it } from 'vitest';
import { ArordError, parseArord, stringifyArord } from '../src/core/arord.js';

const VALID = `ALRI-OPEN-RESPONSIBILITY 1

# Record for opendocs.web
repository: opendocs.web
company: ALRI Group
division: ALRI Development
license: ARGLR

team: core-infrastructure
team-name: Core Infrastructure
lead: @alexsander
maintainers: @alexsander, @ops
reviewers: @reviewer
security: security@alrigroup.com
status: stable
since: 2026-12-10
`;

function lineOf(source: string, needle: string): number {
  const index = source.split('\n').findIndex((line) => line.includes(needle));
  return index + 1;
}

describe('parseArord', () => {
  it('parses a complete record and normalizes handles', () => {
    const record = parseArord(VALID);

    expect(record).toEqual({
      repository: 'opendocs.web',
      company: 'ALRI Group',
      division: 'ALRI Development',
      license: 'ARGLR',
      team: 'core-infrastructure',
      teamName: 'Core Infrastructure',
      lead: 'alexsander',
      maintainers: ['alexsander', 'ops'],
      reviewers: ['reviewer'],
      security: 'security@alrigroup.com',
      status: 'stable',
      since: '2026-12-10',
    });
  });

  it('defaults maintainers to the lead and drops duplicate handles', () => {
    const source = VALID.replace('maintainers: @alexsander, @ops\n', '').replace(
      'reviewers: @reviewer',
      'reviewers: @ops, @ops',
    );
    const record = parseArord(source);

    expect(record.maintainers).toEqual(['alexsander']);
    expect(record.reviewers).toEqual(['ops']);
  });

  it('keeps a # that is not at the start of a line inside the value', () => {
    const record = parseArord(VALID.replace('status: stable', 'note: tracked in #1234'));
    expect(record.note).toBe('tracked in #1234');
  });

  it('rejects a different magic line', () => {
    expect(() => parseArord('ALRI-RESPONSIBILITY 1\n')).toThrowError(ArordError);
    try {
      parseArord(VALID.replace('ALRI-OPEN-RESPONSIBILITY 1', 'AROD 1'));
    } catch (error) {
      expect((error as ArordError).code).toBe('E_ARORD_MAGIC');
      expect((error as ArordError).line).toBe(1);
    }
  });

  it('rejects a line that is not key: value', () => {
    const source = VALID.replace('team: core-infrastructure', 'team core-infrastructure');
    try {
      parseArord(source);
      throw new Error('expected failure');
    } catch (error) {
      expect((error as ArordError).code).toBe('E_ARORD_SYNTAX');
      expect((error as ArordError).line).toBe(lineOf(source, 'team core-infrastructure'));
    }
  });

  it('rejects an unknown field and suggests the closest one', () => {
    const source = VALID.replace('license: ARGLR', 'liscence: ARGLR');
    try {
      parseArord(source);
      throw new Error('expected failure');
    } catch (error) {
      const failure = error as ArordError;
      expect(failure.code).toBe('E_ARORD_UNKNOWN_FIELD');
      expect(failure.message).toContain('Did you mean "license"?');
      expect(failure.message).toContain('.arord:');
    }
  });

  it('rejects duplicated fields', () => {
    const source = VALID.replace('lead: @alexsander', 'lead: @alexsander\nlead: @other');
    expect(() => parseArord(source)).toThrowError(/already declared/);
  });

  it('lists every missing required field', () => {
    try {
      parseArord('ALRI-OPEN-RESPONSIBILITY 1\n');
      throw new Error('expected failure');
    } catch (error) {
      const failure = error as ArordError;
      expect(failure.code).toBe('E_ARORD_MISSING_FIELD');
      expect(failure.message).toContain('repository');
      expect(failure.message).toContain('team-name');
    }
  });

  it('rejects a record that claims another repository', () => {
    expect(() => parseArord(VALID, { expectedRepository: 'arwe' })).toThrowError(
      /declares "opendocs.web" but the repository is "arwe"/,
    );
  });

  it('accepts a case-insensitive repository match', () => {
    const source = VALID.replace('repository: opendocs.web', 'repository: ARDiscordBypass');
    expect(parseArord(source, { expectedRepository: 'ardiscordbypass' }).repository).toBe(
      'ARDiscordBypass',
    );
  });

  it('rejects a company that is not the asset owner', () => {
    expect(() => parseArord(VALID.replace('company: ALRI Group', 'company: ALRI Development'))).toThrowError(
      /not the asset owner/,
    );
  });

  it('rejects a division outside the canonical registry', () => {
    expect(() =>
      parseArord(VALID.replace('division: ALRI Development', 'division: ALRI Space')),
    ).toThrowError(/canonical division registry/);
  });

  it('normalizes the division spelling when it is unambiguous', () => {
    expect(parseArord(VALID.replace('division: ALRI Development', 'division: alri games')).division).toBe(
      'ALRI Games',
    );
  });

  it('rejects an invalid license, team slug and status', () => {
    expect(() => parseArord(VALID.replace('license: ARGLR', 'license: MIT'))).toThrowError(/ARGL license/);
    expect(() => parseArord(VALID.replace('team: core-infrastructure', 'team: Core Infra'))).toThrowError(
      /lowercase team slug/,
    );
    expect(() => parseArord(VALID.replace('status: stable', 'status: shipped'))).toThrowError(
      /not a project status/,
    );
  });

  it('rejects an invalid lead and a lead outside maintainers', () => {
    expect(() => parseArord(VALID.replace('lead: @alexsander', 'lead: @-bad'))).toThrowError(
      /valid GitHub handle/,
    );
    expect(() =>
      parseArord(VALID.replace('maintainers: @alexsander, @ops', 'maintainers: @ops')),
    ).toThrowError(/not listed in maintainers/);
  });

  it('rejects an invalid security contact and date', () => {
    expect(() =>
      parseArord(VALID.replace('security: security@alrigroup.com', 'security: not-an-email')),
    ).toThrowError(/valid e-mail/);
    expect(() => parseArord(VALID.replace('since: 2026-12-10', 'since: December'))).toThrowError(
      /calendar date/,
    );
  });
});

describe('stringifyArord', () => {
  it('round-trips through the parser without loss', () => {
    const record = parseArord(VALID);
    const again = parseArord(stringifyArord(record));
    expect(again).toEqual(record);
  });

  it('produces a deterministic document', () => {
    const record = parseArord(VALID);
    expect(stringifyArord(record)).toBe(stringifyArord(record));
    expect(stringifyArord(record).startsWith('ALRI-OPEN-RESPONSIBILITY 1\n')).toBe(true);
  });
});
