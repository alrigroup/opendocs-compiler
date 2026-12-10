/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

/**
 * Strict TypeScript model of the `alri-opendocs.arod` manifest (schema 1.1.0).
 * The JSON Schema in `schema/arod.schema.json` is the normative contract;
 * these types are the compiler-side mirror used to build the document.
 */

export const AR_OD_SCHEMA_VERSION = '1.1.0' as const;

export type LicenseId = 'ARGNL' | 'ARGLP' | 'ARGLFU' | 'ARGLR';
export type ProjectStatus = 'stable' | 'beta' | 'alpha' | 'rc' | 'deprecated';
export type CalloutVariant = 'note' | 'tip' | 'warning' | 'caution';
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export interface Metadata {
  repository: string;
  title: string;
  division: string;
  team: string;
  version: string;
  license: LicenseId;
  status: ProjectStatus;
  updated_at: string;
  tags: string[];
  description?: string;
  /** GitHub handle of the accountable lead declared in `alri-responsibility.arord`. */
  lead?: string;
}

/**
 * Provenance of the compiled document. Every field here is deterministic: it only
 * changes when the documentation changes, never on unrelated commits, so `--check`
 * stays stable and the SHA-256 keeps meaning something.
 */
export interface SourceProvenance {
  /** Commit that last touched the documentation sources. */
  docs_ref?: string;
  /** ISO-8601 UTC instant of that commit. */
  docs_updated_at?: string;
  /** Ownership record the compiler consumed, bound by digest. */
  ownership?: {
    path: string;
    sha256: string;
  };
}

export type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'code'; language: string; filename?: string; code: string }
  | { type: 'callout'; variant: CalloutVariant; title?: string; text: string }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'api_endpoint'; method: HttpMethod; path: string; description?: string }
  | {
      type: 'source_ref';
      label: string;
      file: string;
      line_start?: number;
      line_end?: number;
      github_url: string;
    }
  | { type: 'image'; src: string; alt: string; caption?: string }
  | { type: 'divider' };

export interface Section {
  id: string;
  order: number;
  title: string;
  blocks: Block[];
}

export interface Chapter {
  id: string;
  order: number;
  title: string;
  category?: string;
  sections: Section[];
}

export interface ArodDocument {
  schema_version: typeof AR_OD_SCHEMA_VERSION;
  metadata: Metadata;
  executive_summary: string;
  chapters: Chapter[];
  source?: SourceProvenance;
}

export interface DivisionRecord {
  id: string;
  name: string;
  kind: 'holding' | 'engineering' | 'product' | 'operations';
  description: string;
}

export interface DivisionRegistry {
  schema_version: string;
  description: string;
  /** Legal entity that owns the assets, independent from the engineering divisions. */
  asset_owner?: string;
  divisions: DivisionRecord[];
}

/** Parsed `alri-responsibility.arord` record (format version 1). */
export interface ArordRecord {
  repository: string;
  company: string;
  division: string;
  license: LicenseId;
  team: string;
  teamName: string;
  lead: string;
  maintainers: string[];
  reviewers: string[];
  security?: string;
  status?: ProjectStatus;
  since?: string;
  note?: string;
}

/**
 * Where the ownership data came from. `arord` is the canonical source; `readme` is the
 * legacy header still accepted during the migration window.
 */
export interface OwnershipEvidence {
  source: 'arord' | 'readme';
  /** Repository-relative path of the record, when one was read. */
  file: string | null;
  /** SHA-256 of the exact bytes of that file. */
  sha256: string | null;
  lead: string | null;
  teamSlug: string | null;
  maintainers: string[];
  reviewers: string[];
  security: string | null;
  company: string;
  since: string | null;
}

export interface ResolvedOwnership {
  division: string;
  /** Display name, stored in `metadata.team`. */
  team: string;
  license: LicenseId;
  status?: ProjectStatus;
  evidence: OwnershipEvidence;
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
}
