/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

import { createHash } from 'node:crypto';

/** Lowercase hex SHA-256 of the exact bytes supplied. */
export function sha256Hex(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

const HEX64 = /^[a-f0-9]{64}$/;

/**
 * Constant-time-ish comparison of two lowercase hex SHA-256 digests.
 * Length and alphabet are validated first, then bytes are XOR-accumulated.
 */
export function constantTimeHexEqual(a: string, b: string): boolean {
  if (!HEX64.test(a) || !HEX64.test(b)) return false;
  let diff = 0;
  for (let i = 0; i < 64; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
