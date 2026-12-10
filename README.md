<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://cdn.alrigroup.com/alridev_full-v-white.png">
    <source media="(prefers-color-scheme: light)" srcset="https://cdn.alrigroup.com/alridev_full-v-black.png">
    <img alt="ALRI Development Logo" src="https://cdn.alrigroup.com/alridev_full-v-white.png" width="280">
  </picture>
</p>

<h1 align="center">opendocs-compiler</h1>
<p align="center"><em>Deterministic compiler that turns Markdown documentation into the strict <code>alri-opendocs.arod</code> manifest consumed by the ALRI GROUP OpenDocs portal.</em></p>

> **Division:** ALRI Development | **Maintainer Team:** Core Infrastructure | **License:** ARGLP
> **Tags:** opendocs, documentation, compiler, typescript, json-schema

---

## Overview

`opendocs-compiler` is the governance and ingestion layer of the **OpenDocs** platform. It reads the
human-facing documentation of a public repository (`README.md`, `DOCS.md` and `docs/*.md`), validates
the mandatory ownership metadata and emits a deterministic JSON manifest (`alri-opendocs.arod`) that
the portal can fetch, hash-verify and render safely.

The manifest is a **build artifact**: developers never edit it by hand. This removes documentation
duplication while keeping the GitHub reading experience intact.

## Features

- **Strict schema validation** (`schema/arod.schema.json`, JSON Schema 2020-12) with a hand-written
  validator that fails closed on unknown properties and unknown block types.
- **Canonical division registry** (`schema/divisions.json`) that prevents typo-generated divisions
  from splitting the portal sidebar.
- **Safe Markdown mapping**: GFM tables, lists, fenced code, blockquote callouts, images, API
  endpoints and source references become typed blocks. Raw HTML is dropped, never rendered.
- **Pinned GitHub URLs**: images and `source_ref` links are rewritten to
  `raw.githubusercontent.com` / `github.com` URLs bound to an explicit ref (commit SHA by default in CI).
- **Deterministic output**: fixed key order, 2-space indentation, `updated_at` derived from
  `SOURCE_DATE_EPOCH` / git commit date. Identical inputs produce identical SHA-256 digests.
- **Zero-warning CI mode**: `--check` fails the build when the committed manifest is stale.

## Requirements & Building

- Node.js **20 LTS or newer**
- npm 10+

```bash
npm ci
npm run build      # tsc -> dist/
npm test           # Vitest suite (39 tests)
npm run check      # type-check only
```

## Configuration & Usage

```bash
# Compile the current repository (writes ./alri-opendocs.arod)
node dist/cli.js compile .

# Verify a committed manifest is current (CI gate)
node dist/cli.js compile . --check

# Validate an existing manifest without recompiling
node dist/cli.js validate ./alri-opendocs.arod

# Inspect the digest of any file
node dist/cli.js hash ./alri-opendocs.arod

# Print the canonical divisions
node dist/cli.js divisions
```

Required ownership header in `README.md`:

```markdown
> **Division:** ALRI Development | **Maintainer Team:** Core Infrastructure | **License:** ARGLP
```

Repositories that have not adopted the header yet can supply the same values explicitly
(values in the README always win):

```bash
node dist/cli.js compile . --division "ALRI Games" --team "Core Infrastructure" --license ARGLP
```

Optional metadata lines understood by the compiler:

```markdown
> **Tags:** sdk, ipc, c11
> **Summary:** One-paragraph executive summary for the portal cover page.
```

Add the reusable workflow to a consumer repository with:

```bash
node dist/cli.js init .
```

## Part of ALRIOS

Official reference link: https://github.com/alrigroup/alrios

---

## 🏢 Credits & Governance

- **Engineering & Architecture**: **[ALRI Development](https://alrigroup.com)** *(Software & Systems Division)*
- **Holding & Asset Management**: **[ALRI Group](https://alrigroup.com)** *(Holding Company)*
- **Licensing**: Governed by **[ARGLP]** owned by ALRI Group.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://cdn.alrigroup.com/alridev_short-v-white.png">
    <source media="(prefers-color-scheme: light)" srcset="https://cdn.alrigroup.com/alridev_short-v-black.png">
    <img alt="ARD Seal" src="https://cdn.alrigroup.com/alridev_short-v-white.png" width="80">
  </picture><br>
  <sub>© 2026 ALRI Group and its affiliates. Engineered by ALRI Development.</sub>
</p>
