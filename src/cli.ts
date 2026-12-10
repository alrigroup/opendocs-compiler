#!/usr/bin/env node
/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { ARORD_FILENAME, parseArord, stringifyArord } from './core/arord.js';
import { compileRepository } from './core/compile.js';
import { CompilerError, EXIT_COMPILE, EXIT_OK, EXIT_OUT_OF_DATE, EXIT_USAGE, EXIT_VALIDATION } from './core/errors.js';
import { readTextFile, writeFileAtomic } from './core/fsx.js';
import type { ArordRecord, LicenseId } from './core/types.js';
import { sha256Hex } from './core/hash.js';
import { validateArod } from './core/schema.js';
import { divisionNames, loadDivisionRegistry, resolveDivision } from './core/divisions.js';
import { writeOwnershipArtifacts } from './core/ownership.js';

const HELP = `opendocs-compiler — ALRI OpenDocs manifest compiler

USAGE
  opendocs-compiler compile [dir] [options]
  opendocs-compiler validate <file.arod>
  opendocs-compiler hash <file>
  opendocs-compiler ownership [show|init|write] [dir] [options]
  opendocs-compiler init [dir]
  opendocs-compiler divisions

COMPILE OPTIONS
  --out <file>         Output manifest path (default: alri-opendocs.arod)
  --ref <ref>          Git ref baked into GitHub links (default: $GITHUB_SHA or branch)
  --version <semver>   Override the detected project version
  --status <status>    stable | beta | alpha | rc | deprecated (default: stable)
  --updated-at <iso>   Override updated_at (default: SOURCE_DATE_EPOCH, git date, previous value)
  --repository <name>  Override the repository slug
  --ownership <file>   Read ownership from an explicit alri-responsibility.arord
  --tags <a,b,c>       Override tags (default: "> **Tags:** a, b" in README.md)
  --summary <text>     Override the executive summary
  --check              Fail when the committed manifest is out of date
  --json               Machine-readable output
  --quiet              Suppress warnings

OWNERSHIP OPTIONS
  --lead <handle>      Accountable lead (required by "ownership init")
  --team <slug>        Team slug (required by "ownership init")
  --team-name <name>   Human team name (required by "ownership init")
  --division <name>    Division (default: ALRI Development)
  --license <id>       License (default: ARGLP)
  --company <name>     Asset owner (default: from schema/divisions.json)
  --check              With "ownership write": fail instead of writing when stale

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
    case 'ownership':
      return runOwnership(positional, flags);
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
    ownershipPath: flagString(flags, 'ownership'),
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

function runOwnership(positional: string[], flags: Flags): number {
  const action = positional[0] ?? 'show';
  const root = resolve(positional[1] ?? '.');

  if (action === 'init') return runOwnershipInit(root, flags);
  if (action !== 'show' && action !== 'write') {
    process.stderr.write(`Unknown ownership action: ${action}\n\n${HELP}`);
    return EXIT_USAGE;
  }

  const recordPath = join(root, ARORD_FILENAME);
  if (!existsSync(recordPath)) {
    process.stderr.write(
      `${ARORD_FILENAME} not found at ${root}.\n` +
        `Create it: opendocs-compiler ownership init ${positional[1] ?? '.'} --lead <handle> --team <slug> --team-name "<name>"\n`,
    );
    return EXIT_USAGE;
  }

  const text = readTextFile(recordPath);
  const record = parseArord(text, { expectedRepository: basename(root) });
  const sha256 = sha256Hex(text);

  if (action === 'show') {
    const artifacts = writeOwnershipArtifacts({ root, record, write: false });

    if (flags.json === true) {
      process.stdout.write(
        `${JSON.stringify(
          {
            path: recordPath,
            sha256,
            record,
            dev: {
              readme_header_outdated: artifacts.readmeChanged,
              codeowners_outdated: artifacts.codeownersChanged,
            },
          },
          null,
          2,
        )}\n`,
      );
      return EXIT_OK;
    }

    process.stdout.write(
      [
        record.repository,
        `  company    ${record.company}`,
        `  division   ${record.division}`,
        `  team       ${record.teamName} (${record.team})`,
        `  lead       @${record.lead}`,
        `  maintainers ${record.maintainers.map((handle) => `@${handle}`).join(', ')}`,
        `  reviewers  ${record.reviewers.length > 0 ? record.reviewers.map((handle) => `@${handle}`).join(', ') : '—'}`,
        `  security   ${record.security ?? '—'}`,
        `  license    ${record.license}`,
        `  status     ${record.status ?? '—'}`,
        `  sha256     ${sha256}`,
        '',
      ].join('\n'),
    );
    return EXIT_OK;
  }

  const check = flags.check === true;
  const result = writeOwnershipArtifacts({ root, record, write: !check });
  const lines = [
    `README.md header  ${result.readmeChanged ? (check ? 'out of date' : 'updated') : 'unchanged'}`,
    `CODEOWNERS        ${result.codeownersChanged ? (check ? 'out of date' : 'updated') : 'unchanged'}`,
  ];
  process.stdout.write(`${lines.join('\n')}\n`);

  if (check && (result.readmeChanged || result.codeownersChanged)) {
    process.stderr.write('Derived ownership artifacts are stale. Run: opendocs-compiler ownership write\n');
    return EXIT_OUT_OF_DATE;
  }
  return EXIT_OK;
}

function runOwnershipInit(root: string, flags: Flags): number {
  const recordPath = join(root, ARORD_FILENAME);
  if (existsSync(recordPath) && flags.force !== true) {
    process.stderr.write(`${ARORD_FILENAME} already exists at ${root}. Use --force to overwrite.\n`);
    return EXIT_USAGE;
  }

  const lead = flagString(flags, 'lead');
  const team = flagString(flags, 'team');
  const teamName = flagString(flags, 'team-name');
  if (!lead || !team || !teamName) {
    process.stderr.write(
      'ownership init requires --lead <handle> --team <slug> --team-name "<name>"\n',
    );
    return EXIT_USAGE;
  }

  const registry = loadDivisionRegistry();
  const divisionRecord = resolveDivision(flagString(flags, 'division') ?? 'ALRI Development', registry);
  if (!divisionRecord) {
    process.stderr.write(
      `Unknown division. Allowed: ${registry.divisions.map((division) => division.name).join(', ')}.\n`,
    );
    return EXIT_USAGE;
  }

  const handle = lead.replace(/^@+/, '');
  const record: ArordRecord = {
    repository: basename(root),
    company: flagString(flags, 'company') ?? registry.asset_owner ?? 'ALRI GROUP',
    division: divisionRecord.name,
    license: (flagString(flags, 'license') ?? 'ARGLP').toUpperCase() as LicenseId,
    team,
    teamName,
    lead: handle,
    maintainers: [handle],
    reviewers: [],
  };

  const serialized = stringifyArord(record);
  // Round-trip through the parser so an invalid scaffold never reaches disk.
  const validated = parseArord(serialized, { expectedRepository: basename(root) });

  writeFileAtomic(recordPath, serialized);
  process.stdout.write(
    [
      `Created ${recordPath}`,
      `  ${validated.division} · ${validated.teamName} · lead @${validated.lead}`,
      '',
      'Next: opendocs-compiler ownership write',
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
