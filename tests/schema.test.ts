/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { validateArod } from '../src/core/schema.js';
import type { ArodDocument } from '../src/core/types.js';

const schemaPath = resolve(import.meta.dirname, '../schema/arod.schema.json');
const schema = JSON.parse(readFileSync(schemaPath, 'utf8'));
const ajv = new Ajv2020({ allErrors: true, strict: true });
const schemaValidator = ajv.compile(schema);

function validDocument(): ArodDocument {
  return {
    schema_version: '1.0.0',
    metadata: {
      repository: 'alri-example-sdk',
      title: 'ALRI Example SDK',
      division: 'ALRI Development',
      team: 'Core Infrastructure',
      version: '1.2.0',
      license: 'ARGLP',
      status: 'stable',
      updated_at: '2026-12-10T12:00:00.000Z',
      tags: ['sdk', 'ipc'],
      description: 'Example SDK.',
    },
    executive_summary: 'Example summary.',
    chapters: [
      {
        id: 'architecture',
        order: 1,
        title: 'Architecture',
        category: 'Core',
        sections: [
          {
            id: 'overview',
            order: 1,
            title: 'Overview',
            blocks: [
              { type: 'paragraph', text: 'Hello.' },
              { type: 'divider' },
            ],
          },
        ],
      },
    ],
  };
}

describe('strict schema validation', () => {
  it('accepts the reference document and matches the JSON Schema contract', () => {
    const document = validDocument();
    const result = validateArod(document);
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);

    const valid = schemaValidator(document);
    expect(schemaValidator.errors ?? []).toEqual([]);
    expect(valid).toBe(true);
  });

  it('rejects unknown properties at every level', () => {
    const document = validDocument() as unknown as Record<string, unknown>;
    document.extra = true;
    const result = validateArod(document);
    expect(result.ok).toBe(false);
    expect(schemaValidator(document)).toBe(false);
  });

  it('rejects unknown block types', () => {
    const document = validDocument();
    (document.chapters[0].sections[0].blocks as unknown[]) = [{ type: 'iframe', src: 'https://evil' }];
    const result = validateArod(document);
    expect(result.ok).toBe(false);
    expect(result.issues[0].message).toContain('Unsupported block type');
  });

  it('rejects duplicate chapter and section ordering', () => {
    const document = validDocument();
    document.chapters.push({ ...document.chapters[0] });
    const result = validateArod(document);
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.message.includes('Duplicate chapter id'))).toBe(true);
    expect(result.issues.some((issue) => issue.message.includes('Duplicate chapter order'))).toBe(true);
  });

  it('rejects non-canonical divisions', () => {
    const document = validDocument();
    document.metadata.division = 'ALRI Developmnet';
    const result = validateArod(document);
    expect(result.ok).toBe(false);
    expect(result.issues[0].path).toBe('$.metadata.division');
  });

  it('rejects tables whose rows do not match the header count', () => {
    const document = validDocument();
    document.chapters[0].sections[0].blocks = [
      { type: 'table', headers: ['A', 'B'], rows: [['1']] },
    ];
    const result = validateArod(document);
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.message.includes('cells but the table has'))).toBe(true);
  });

  it('rejects non-HTTPS image sources', () => {
    const document = validDocument();
    document.chapters[0].sections[0].blocks = [
      { type: 'image', src: 'http://raw.githubusercontent.com/a/b/main/x.png', alt: 'x' },
    ];
    expect(validateArod(document).ok).toBe(false);
  });
});
