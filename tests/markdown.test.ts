/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { markdownToChapters, stripMetadataLines, type MarkdownContext } from '../src/core/markdown.js';
import type { Block } from '../src/core/types.js';

const FIXTURE = resolve(import.meta.dirname, 'fixtures/repo');

const context: MarkdownContext = {
  root: FIXTURE,
  repo: { owner: 'alrigroup', name: 'alri-example-sdk' },
  ref: 'deadbeef',
  warnings: [],
};

function compileFixture() {
  const sources = [
    {
      path: 'DOCS.md',
      markdown: stripMetadataLines(readFileSync(resolve(FIXTURE, 'DOCS.md'), 'utf8')),
      fallbackTitle: 'Example SDK',
    },
    {
      path: 'docs/01-architecture.md',
      markdown: stripMetadataLines(readFileSync(resolve(FIXTURE, 'docs/01-architecture.md'), 'utf8')),
      fallbackTitle: 'Architecture',
    },
  ];
  return markdownToChapters(sources, context);
}

function allBlocks(chapters: ReturnType<typeof compileFixture>): Block[] {
  return chapters.flatMap((chapter) => chapter.sections.flatMap((section) => section.blocks));
}

describe('markdown to chapters', () => {
  const chapters = compileFixture();

  it('maps each Markdown H1 to a chapter and H2 to a section', () => {
    expect(chapters.map((chapter) => chapter.title)).toEqual([
      'Example SDK Technical Manual',
      'Architecture',
    ]);
    expect(chapters[0].sections.map((section) => section.title)).toEqual([
      'Overview',
      'Architecture',
      'API',
    ]);
    expect(chapters[1].sections.map((section) => section.title)).toEqual([
      'Core Pipeline',
      'Failure Modes',
    ]);
  });

  it('assigns stable sequential orders and unique kebab-case ids', () => {
    expect(chapters.map((chapter) => chapter.order)).toEqual([1, 2]);
    expect(chapters[0].id).toBe('example-sdk-technical-manual');
    expect(chapters[0].sections.map((section) => section.id)).toEqual(['overview', 'architecture', 'api']);
    const ids = new Set(chapters.flatMap((chapter) => [chapter.id, ...chapter.sections.map((s) => s.id)]));
    expect(ids.size).toBe(6);
  });

  it('converts lists, tables and fenced code with filename metadata', () => {
    const blocks = allBlocks([chapters[0]]);
    const list = blocks.find((block) => block.type === 'list');
    expect(list).toMatchObject({
      ordered: false,
      items: ['Zero-copy memfd delivery', 'Strict C11 compliance', 'Constant-time hash verification'],
    });

    const table = blocks.find((block) => block.type === 'table');
    expect(table).toMatchObject({
      headers: ['Component', 'Protocol', 'Port'],
      rows: [
        ['ARWS', 'IPC', '9500'],
        ['ARWE', 'memfd', '3016'],
      ],
    });

    const code = blocks.find((block) => block.type === 'code');
    expect(code).toMatchObject({ language: 'c', filename: 'register.c' });
    expect((code as { code: string }).code).toContain('ar_ipc_call');
  });

  it('drops an alert marker that has no prose', () => {
    const chapters_ = markdownToChapters(
      [
        {
          path: 'DOCS.md',
          markdown: '# Manual\n\n> [!CAUTION]\n> ## Deprecated\n\nBody text.\n',
          fallbackTitle: 'Manual',
        },
      ],
      context,
    );
    const blocks = allBlocks(chapters_);
    expect(blocks.some((block) => block.type === 'callout')).toBe(false);
    expect(blocks.some((block) => block.type === 'heading' || block.type === 'paragraph')).toBe(true);
  });

  it('parses GFM callouts with variant, title and body', () => {
    const callout = allBlocks([chapters[0]]).find((block) => block.type === 'callout');
    expect(callout).toEqual({
      type: 'callout',
      variant: 'warning',
      title: 'Stability',
      text: 'The framing layer is still experimental and may change without notice.',
    });
  });

  it('resolves relative images to pinned raw.githubusercontent.com URLs', () => {
    const image = allBlocks([chapters[0]]).find((block) => block.type === 'image');
    expect(image).toEqual({
      type: 'image',
      src: 'https://raw.githubusercontent.com/alrigroup/alri-example-sdk/deadbeef/docs/assets/architecture.png',
      alt: 'Architecture diagram',
    });
  });

  it('converts repository links with line ranges to source_ref blocks', () => {
    const sourceRef = allBlocks([chapters[0]]).find((block) => block.type === 'source_ref');
    expect(sourceRef).toEqual({
      type: 'source_ref',
      label: 'arwe_server.c',
      file: 'src/arwe_server.c',
      line_start: 10,
      line_end: 20,
      github_url: 'https://github.com/alrigroup/alri-example-sdk/blob/deadbeef/src/arwe_server.c#L10-L20',
    });
  });

  it('detects API endpoint paragraphs without matching prose', () => {
    const blocks = allBlocks([chapters[0]]);
    expect(blocks).toContainEqual({
      type: 'api_endpoint',
      method: 'GET',
      path: '/arapi/opendocs/index.json',
      description: 'Returns the consolidated documentation index.',
    });
    const prose = blocks.filter((block): block is Extract<Block, { type: 'paragraph' }> => block.type === 'paragraph');
    expect(prose.some((block) => block.text.startsWith('GET the file'))).toBe(true);
  });

  it('keeps H3+ headings as heading blocks', () => {
    const heading = allBlocks([chapters[0]]).find(
      (block) => block.type === 'heading' && block.text === 'Deep Dive',
    );
    expect(heading).toEqual({ type: 'heading', level: 3, text: 'Deep Dive' });
  });
});

describe('security invariants', () => {
  it('never emits raw HTML blocks', () => {
    const warnings: string[] = [];
    const chapters = markdownToChapters(
      [
        {
          path: 'DOCS.md',
          markdown: '# Title\n\n<div onclick="alert(1)">raw</div>\n\nSafe text.\n',
          fallbackTitle: 'Title',
        },
      ],
      { ...context, warnings },
    );

    const blocks = allBlocks(chapters);
    expect(blocks.some((block) => block.type === 'paragraph' && block.text.includes('<div'))).toBe(false);
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('raw HTML block ignored');
  });

  it('drops images from hosts outside the allowlist', () => {
    const warnings: string[] = [];
    const chapters = markdownToChapters(
      [
        {
          path: 'DOCS.md',
          markdown: '# Title\n\n![evil](https://evil.example.com/x.png)\n\n![ok](https://cdn.alrigroup.com/logo.png)\n',
          fallbackTitle: 'Title',
        },
      ],
      { ...context, warnings },
    );

    const images = allBlocks(chapters).filter((block) => block.type === 'image');
    expect(images).toHaveLength(1);
    expect(warnings.some((warning) => warning.includes('image host not allowed'))).toBe(true);
  });

  it('ignores javascript: links instead of emitting them', () => {
    const chapters = markdownToChapters(
      [
        {
          path: 'DOCS.md',
          markdown: '# Title\n\n[click](javascript:alert(1))\n',
          fallbackTitle: 'Title',
        },
      ],
      context,
    );
    const blocks = allBlocks(chapters);
    expect(JSON.stringify(blocks)).not.toContain('javascript:');
  });
});
