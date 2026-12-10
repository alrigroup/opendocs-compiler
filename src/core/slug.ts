/*
 * Copyright (c) 2026 ALRIGROUP and its affiliates.
 * Engineered and maintained by ALRI Development.
 *
 * Governed under the ARGLP (ALRI GROUP LICENSE PERMISSIVE).
 */

const MAX_SLUG_LENGTH = 80;

/** Converts arbitrary text into a schema-compliant anchor id. */
export function slugify(input: string): string {
  const ascii = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const slug = ascii
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, '');

  return slug.length > 0 ? slug : 'section';
}

/** Returns a slug that is not already present in `used`, then records it. */
export function uniqueSlug(base: string, used: Set<string>): string {
  const slug = slugify(base);
  if (!used.has(slug)) {
    used.add(slug);
    return slug;
  }

  let counter = 2;
  let candidate = `${slug}-${counter}`;
  while (used.has(candidate)) {
    counter += 1;
    candidate = `${slug}-${counter}`;
  }
  used.add(candidate);
  return candidate;
}
