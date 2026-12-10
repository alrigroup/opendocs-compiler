/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

/** Structured, actionable compiler error. Exit code is derived from `code`. */
export class CompilerError extends Error {
  public readonly code: string;
  public readonly hint?: string;

  constructor(code: string, message: string, hint?: string) {
    super(message);
    this.name = 'CompilerError';
    this.code = code;
    this.hint = hint;
  }
}

export const EXIT_OK = 0;
export const EXIT_USAGE = 2;
export const EXIT_COMPILE = 3;
export const EXIT_VALIDATION = 4;
export const EXIT_OUT_OF_DATE = 5;
