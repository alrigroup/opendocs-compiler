/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

/**
 * Strict TypeScript model of the `alri-opendocs.arod` manifest (schema 1.0.0).
 * The JSON Schema in `schema/arod.schema.json` is the normative contract;
 * these types are the compiler-side mirror used to build the document.
 */

export const AR_OD_SCHEMA_VERSION = '1.0.0' as const;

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
  divisions: DivisionRecord[];
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
}
