#!/usr/bin/env node
/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { compileRepository } from './core/compile.js';
import { CompilerError, EXIT_COMPILE, EXIT_OK, EXIT_OUT_OF_DATE, EXIT_USAGE, EXIT_VALIDATION } from './core/errors.js';
import { readTextFile, writeFileAtomic } from './core/fsx.js';
import { sha256Hex } from './core/hash.js';
import { validateArod } from './core/schema.js';
import { divisionNames } from './core/divisions.js';

const HELP = `opendocs-compiler — ALRI OpenDocs manifest compiler

USAGE
  opendocs-compiler compile [dir] [options]
  opendocs-compiler validate <file.arod>
  opendocs-compiler hash <file>
  opendocs-compiler init [dir]
  opendocs-compiler divisions

COMPILE OPTIONS
  --out <file>         Output manifest path (default: alri-opendocs.arod)
  --ref <ref>          Git ref baked into GitHub links (default: $GITHUB_SHA or branch)
  --version <semver>   Override the detected project version
  --status <status>    stable | beta | alpha | rc | deprecated (default: stable)
  --updated-at <iso>   Override updated_at (default: SOURCE_DATE_EPOCH, git date, previous value)
  --repository <name>  Override the repository slug
  --division <name>    Override the division (must exist in schema/divisions.json)
  --team <name>        Override the maintainer team
  --license <id>       Override the license (ARGNL, ARGLP, ARGLFU, ARGLR)
  --tags <a,b,c>       Override tags (default: "> **Tags:** a, b" in README.md)
  --summary <text>     Override the executive summary
  --check              Fail when the committed manifest is out of date
  --json               Machine-readable output
  --quiet              Suppress warnings

EXIT CODES
  0 success   2 usage   3 compile error   4 invalid manifest   5 out of date
`;

interface Flags {
  [key: string]: string | boolean;
}

function parseArgs(argv: string[]): { command: string; positional: string[]; flags: Flags } {
  const [command = '', ...rest] = argv;
  const positional: string[] = [];
  const flags: Flags = {};

  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (!token.startsWith('--')) {
      positional.push(token);
      continue;
    }

    const body = token.slice(2);
    const equals = body.indexOf('=');
    if (equals !== -1) {
      flags[body.slice(0, equals)] = body.slice(equals + 1);
      continue;
    }

    const next = rest[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[body] = next;
      index += 1;
    } else {
      flags[body] = true;
    }
  }

  return { command, positional, flags };
}

function flagString(flags: Flags, key: string): string | undefined {
  const value = flags[key];
  return typeof value === 'string' ? value : undefined;
}

function main(argv: string[]): number {
  const { command, positional, flags } = parseArgs(argv);

  if (flags.help || command === 'help' || command === '--help' || command === '') {
    process.stdout.write(HELP);
    return EXIT_OK;
  }

  switch (command) {
    case 'compile':
      return runCompile(positional[0], flags);
    case 'validate':
      return runValidate(positional[0]);
    case 'hash':
      return runHash(positional[0]);
    case 'init':
      return runInit(positional[0]);
    case 'divisions':
      return runDivisions();
    default:
      process.stderr.write(`Unknown command: ${command}\n\n${HELP}`);
      return EXIT_USAGE;
  }
}

function runCompile(target: string | undefined, flags: Flags): number {
  const root = resolve(target ?? '.');
  const outFile = flagString(flags, 'out') ?? 'alri-opendocs.arod';

  const result = compileRepository({
    root,
    outFile,
    ref: flagString(flags, 'ref'),
    version: flagString(flags, 'version'),
    status: flagString(flags, 'status'),
    updatedAt: flagString(flags, 'updated-at'),
    repository: flagString(flags, 'repository'),
    division: flagString(flags, 'division'),
    team: flagString(flags, 'team'),
    license: flagString(flags, 'license'),
    tags: flagString(flags, 'tags'),
    summary: flagString(flags, 'summary'),
    lenient: flags.lenient === true,
  });

  if (flags.quiet !== true) {
    for (const warning of result.warnings) {
      process.stderr.write(`warning: ${warning}\n`);
    }
  }

  const outputPath = join(root, outFile);

  if (flags.check === true) {
    const current = existsSync(outputPath) ? readTextFile(outputPath) : null;
    if (current === result.json) {
      process.stdout.write(`Manifest is up to date (${result.hash}).\n`);
      return EXIT_OK;
    }
    process.stderr.write(
      `Manifest is out of date: ${outputPath}\nExpected SHA-256 ${result.hash}.\nRun the compiler and commit the result.\n`,
    );
    return EXIT_OUT_OF_DATE;
  }

  writeFileAtomic(outputPath, result.json);

  if (flags.json === true) {
    process.stdout.write(
      `${JSON.stringify(
        {
          output: outputPath,
          sha256: result.hash,
          bytes: result.bytes,
          chapters: result.document.chapters.length,
          sections: result.document.chapters.reduce((total, chapter) => total + chapter.sections.length, 0),
          warnings: result.warnings,
        },
        null,
        2,
      )}\n`,
    );
    return EXIT_OK;
  }

  process.stdout.write(
    [
      `Compiled ${result.document.metadata.repository} (${result.document.metadata.division})`,
      `  output   ${outputPath}`,
      `  sha256   ${result.hash}`,
      `  size     ${result.bytes} bytes`,
      `  chapters ${result.document.chapters.length}`,
      '',
    ].join('\n'),
  );
  return EXIT_OK;
}

function runValidate(target: string | undefined): number {
  if (!target) {
    process.stderr.write('validate requires a manifest path.\n');
    return EXIT_USAGE;
  }

  const path = resolve(target);
  if (!existsSync(path)) {
    process.stderr.write(`Manifest not found: ${path}\n`);
    return EXIT_USAGE;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readTextFile(path));
  } catch (error) {
    process.stderr.write(`Invalid JSON: ${(error as Error).message}\n`);
    return EXIT_VALIDATION;
  }

  const result = validateArod(parsed);
  if (result.ok) {
    process.stdout.write(`Manifest is valid (${sha256Hex(readTextFile(path))}).\n`);
    return EXIT_OK;
  }

  process.stderr.write(`Manifest is invalid (${result.issues.length} issue(s)):\n`);
  for (const issue of result.issues) {
    process.stderr.write(`  - ${issue.path}: ${issue.message}\n`);
  }
  return EXIT_VALIDATION;
}

function runHash(target: string | undefined): number {
  if (!target) {
    process.stderr.write('hash requires a file path.\n');
    return EXIT_USAGE;
  }
  const path = resolve(target);
  if (!existsSync(path)) {
    process.stderr.write(`File not found: ${path}\n`);
    return EXIT_USAGE;
  }
  process.stdout.write(`${sha256Hex(readFileSync(path))}\n`);
  return EXIT_OK;
}

const WORKFLOW_TEMPLATE = `# OpenDocs manifest compilation (generated by @alrigroup/opendocs-compiler)
name: OpenDocs Compiler

on:
  push:
    branches: [main]
    paths:
      - "README.md"
      - "DOCS.md"
      - "docs/**"
      - "package.json"
      - "*.arappmanifest"
  workflow_dispatch:

permissions:
  contents: write

jobs:
  compile:
    uses: alrigroup/opendocs-compiler/.github/workflows/compile.yml@v1
`;

function runInit(target: string | undefined): number {
  const root = resolve(target ?? '.');
  const workflowPath = join(root, '.github', 'workflows', 'opendocs.yml');

  if (existsSync(workflowPath)) {
    process.stdout.write(`Workflow already exists: ${workflowPath}\n`);
  } else {
    mkdirSync(dirname(workflowPath), { recursive: true });
    writeFileSync(workflowPath, WORKFLOW_TEMPLATE, 'utf8');
    process.stdout.write(`Created ${workflowPath}\n`);
  }

  const readmePath = join(root, 'README.md');
  if (!existsSync(readmePath)) {
    process.stdout.write('README.md not found: add the ownership header manually.\n');
    return EXIT_OK;
  }

  const readme = readTextFile(readmePath);
  if (!/\*\*Division:\*\*/.test(readme)) {
    process.stdout.write(
      [
        '',
        'Add this header below the README title:',
        '',
        '> **Division:** ALRI Development | **Maintainer Team:** Core Infrastructure | **License:** ARGLP',
        '',
      ].join('\n'),
    );
  }

  return EXIT_OK;
}

function runDivisions(): number {
  for (const name of divisionNames()) {
    process.stdout.write(`${name}\n`);
  }
  return EXIT_OK;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  if (error instanceof CompilerError) {
    process.stderr.write(`error [${error.code}]: ${error.message}\n`);
    if (error.hint) process.stderr.write(`hint: ${error.hint}\n`);
    process.exitCode = EXIT_COMPILE;
  } else {
    process.stderr.write(`unexpected error: ${(error as Error).stack ?? String(error)}\n`);
    process.exitCode = EXIT_COMPILE;
  }
}
