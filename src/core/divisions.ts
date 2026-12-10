/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CompilerError } from './errors.js';
import type { DivisionRecord, DivisionRegistry } from './types.js';

const DEFAULT_REGISTRY_URL = new URL('../../schema/divisions.json', import.meta.url);

let cached: DivisionRegistry | null = null;

/** Loads the canonical division registry shipped with the compiler. */
export function loadDivisionRegistry(registryPath?: string): DivisionRegistry {
  if (!registryPath && cached) return cached;

  const path = registryPath ?? fileURLToPath(DEFAULT_REGISTRY_URL);
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    throw new CompilerError('E_DIVISION_REGISTRY', `Cannot read division registry at ${path}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CompilerError('E_DIVISION_REGISTRY', `Division registry is not valid JSON: ${path}`);
  }

  const registry = parsed as DivisionRegistry;
  if (!registry || !Array.isArray(registry.divisions) || registry.divisions.length === 0) {
    throw new CompilerError('E_DIVISION_REGISTRY', 'Division registry has no divisions');
  }
  for (const division of registry.divisions) {
    if (!division.id || !division.name) {
      throw new CompilerError('E_DIVISION_REGISTRY', 'Division entries require id and name');
    }
  }

  if (!registryPath) cached = registry;
  return registry;
}

/**
 * Resolves a division name against the canonical registry.
 * Exact match wins; a unique case-insensitive match is normalized to the
 * canonical spelling so `ALRI Group` and `ALRI GROUP` do not split the sidebar.
 */
export function resolveDivision(
  value: string,
  registry: DivisionRegistry = loadDivisionRegistry(),
): DivisionRecord | null {
  const needle = value.trim();
  const exact = registry.divisions.find((division) => division.name === needle);
  if (exact) return exact;

  const folded = needle.toLowerCase();
  const matches = registry.divisions.filter((division) => division.name.toLowerCase() === folded);
  return matches.length === 1 ? matches[0] : null;
}

export function divisionNames(registry: DivisionRegistry = loadDivisionRegistry()): string[] {
  return registry.divisions.map((division) => division.name);
}
