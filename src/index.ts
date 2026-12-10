/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

export { compileRepository } from './core/compile.js';
export type { CompileOptions, CompileResult } from './core/compile.js';
export { validateArod } from './core/schema.js';
export { serializeArod, byteLength, assertWithinSizeLimit, MAX_AROD_BYTES } from './core/serialize.js';
export { sha256Hex, constantTimeHexEqual } from './core/hash.js';
export { loadDivisionRegistry, resolveDivision, divisionNames } from './core/divisions.js';
export { parseOwnership, parseTitle, parseDescription, parseTags, detectVersion } from './core/metadata.js';
export { slugify, uniqueSlug } from './core/slug.js';
export { AR_OD_SCHEMA_VERSION } from './core/types.js';
export type {
  ArodDocument,
  Block,
  Chapter,
  DivisionRecord,
  Section,
  ValidationIssue,
  ValidationResult,
} from './core/types.js';
