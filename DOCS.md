# opendocs-compiler — Technical Manual

> **Summary:** Deterministic, fail-closed compiler that converts ALRI GROUP public repository documentation into the strict `alri-opendocs.arod` manifest.

> **Division:** ALRI Development | **Maintainer Team:** Core Infrastructure | **License:** ARGLP

---

## 1. Purpose and Position in the Platform

OpenDocs exposes the open-source documentation of every ALRI GROUP division as a public,
read-only portal. The portal cannot consume loose Markdown: it needs a deterministic,
machine-verifiable manifest. `opendocs-compiler` is the only component allowed to produce that
manifest.

**Pipeline position:**

```text
Repository (README.md + DOCS.md + docs/*.md)
        │
        ▼
opendocs-compiler  ──►  alri-opendocs.arod  ──►  committed by CI
        │                                          │
        ▼                                          ▼
opendocs.worker (SHA-256, index)          Browser (fetch + SHA-256 check + render)
```

The compiler is **not** a runtime dependency of the portal. It runs in GitHub Actions.

---

## 2. Module Map

| Module | Responsibility |
| :--- | :--- |
| `src/cli.ts` | Argument parsing, exit codes, human/JSON output, `init` workflow generator. |
| `src/core/compile.ts` | Orchestrates metadata, sources, chapters, validation and serialization. |
| `src/core/metadata.ts` | Ownership header, title, description, tags, version and timestamp resolution. |
| `src/core/markdown.ts` | mdast (remark + GFM) to typed `Block` conversion; image and source-reference resolution. |
| `src/core/schema.ts` | Strict structural validator (unknown keys, block types, limits, canonical divisions). |
| `src/core/serialize.ts` | Fixed key order, 2-space JSON, 5 MiB ceiling. |
| `src/core/divisions.ts` | Canonical division registry loader and case-insensitive normalizer. |
| `src/core/fsx.ts` | Path-traversal guard, atomic writes, deterministic `docs/` ordering. |
| `src/core/hash.ts` | SHA-256 and constant-time hex comparison. |
| `src/core/slug.ts` | Kebab-case anchor generation with collision suffixes. |

---

## 3. Manifest Contract (`schema_version: "1.1.0"`)

The normative contract is `schema/arod.schema.json` (JSON Schema 2020-12). The TypeScript mirror
lives in `src/core/types.ts`.

```jsonc
{
  "schema_version": "1.1.0",
  "metadata": {
    "repository": "alri-example-sdk",
    "title": "ALRI Example SDK",
    "division": "ALRI Development",
    "team": "Core Infrastructure",
    "version": "1.2.0",
    "license": "ARGLP",
    "status": "stable",
    "updated_at": "2026-12-10T12:00:00.000Z",
    "tags": ["sdk", "ipc"],
    "description": "Optional one-line description.",
    "lead": "alexsanderalri"
  },
  "executive_summary": "Cover-page summary.",
  "source": {
    "docs_ref": "<40-hex commit that last touched the docs>",
    "docs_updated_at": "2026-12-10T18:07:09.000Z",
    "ownership": {
      "path": "alri-responsibility.arord",
      "sha256": "<64-hex digest of the record>"
    }
  },
  "chapters": [
    {
      "id": "architecture",
      "order": 1,
      "title": "Architecture",
      "sections": [
        { "id": "overview", "order": 1, "title": "Overview", "blocks": [] }
      ]
    }
  ]
}
```

### 3.1 Block types and their Markdown origin

| Block | Produced from | Notes |
| :--- | :--- | :--- |
| `paragraph` | Paragraph text | Inline formatting is flattened to plain text. |
| `heading` | `###` … `######` | `H1` starts a chapter, `H2` starts a section. |
| `code` | Fenced code | `language` from the info string; `filename` from `title="…"` or a bare filename. |
| `callout` | Blockquote | `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]` map to `note`/`tip`/`warning`/`caution`. |
| `table` | GFM table | Rows are padded/truncated to the header count. |
| `list` | Ordered/unordered list | Nested items are flattened with an en dash indent. |
| `api_endpoint` | Paragraph starting with `METHOD /path` | Only uppercase HTTP verbs followed by a `/` path. Prose such as "GET the file…" is ignored. |
| `source_ref` | Link to a repository file (`path#L10-L20`) or `@source:path#L10` | The file must exist in the repository; the URL is pinned to the build ref. |
| `image` | Image paragraph | Only `.png/.webp/.jpg/.jpeg/.gif/.svg` on `raw.githubusercontent.com` or `cdn.alrigroup.com`. |
| `divider` | `---` | Structural separator. |

### 3.2 Rejected by design

- Raw HTML blocks (`<div>`, `<script>`, `<iframe>`) — dropped with a warning.
- Inline HTML inside paragraphs — stripped.
- `data:`, `javascript:`, `file:` and non-HTTPS image URLs.
- Images from hosts outside the allowlist.
- Unknown block types and unknown JSON properties.

---

## 4. Metadata Resolution Rules

### 4.1 Ownership (mandatory)

Canonical source: `alri-responsibility.arord` at the repository root. Format, grammar and field
table live in [docs/arord-spec.md](docs/arord-spec.md); this section only covers resolution.

- `division` must resolve against `schema/divisions.json` (case-insensitive, normalized to the
  canonical spelling).
- `company` must equal `asset_owner` in `schema/divisions.json` (`ALRI Group`) — the legal entity,
  not a division.
- `license` must be one of `ARGNL`, `ARGLP`, `ARGLFU`, `ARGLR`.
- `lead` must be a GitHub handle and must also appear in `maintainers`.
- Missing record → falls back to the legacy README header with a deprecation warning; missing both
  → `E_OWNERSHIP_MISSING`.
- Unknown field, duplicated field, unknown division or unknown license → `E_ARORD_*` with the
  offending line number.

The compiler emits the resolved identity into the manifest (`metadata.team`, `metadata.lead`) and
binds the record by digest (`source.ownership.sha256`). The legacy header line, when present, is
removed before Markdown parsing so it never becomes a callout.

`ownership write` regenerates the two derived artifacts — the single-line header in `README.md`
and `CODEOWNERS` — and is idempotent. `ownership write --check` exits `5` when either is stale.

### 4.2 Version precedence

1. `--version` flag (strict SemVer, a leading `v` is accepted)
2. `package.json` → `version`
3. `*.arappmanifest` → `version`
4. latest git tag
5. `0.0.0`

### 4.3 `updated_at` precedence

1. `--updated-at`
2. `SOURCE_DATE_EPOCH`
3. `git log -1 --format=%cI -- README.md DOCS.md AGENTS.md docs` (documentation-scoped)
4. `git log -1 --format=%cI` (repository head)
5. previous manifest value
6. current time

`updated_at` is documentation-scoped on purpose: a code-only commit leaves the manifest digest
untouched, so `--check` fails only when the documentation actually changed. The same commit feeds
`source.docs_ref` and `source.docs_updated_at`.

CI therefore produces byte-identical manifests for the same documentation state.

### 4.4 Executive summary precedence

1. `> **Summary:** …` in `README.md`
2. `> **Summary:** …` in `DOCS.md` or `docs/*.md`
3. README description (first prose paragraph)
4. `Technical documentation for <title>.`

---

## 5. Source Selection

| Repository layout | Compiled sources |
| :--- | :--- |
| `DOCS.md` + `docs/*.md` | both, in that order |
| `DOCS.md` only | `DOCS.md` |
| `docs/*.md` only | sorted `docs/` files, each file → one chapter |
| Neither | `README.md` becomes the only source |

`docs/` files are ordered by leading numeric prefix (`01-`, `02-`), then lexicographically.
Nested folders become the chapter `category`.

---

## 6. Determinism and Integrity

- Key order is canonical and independent of input order.
- Serialization is `JSON.stringify(ordered, null, 2) + "\n"`.
- The CLI prints the resulting SHA-256; the portal recomputes it in the browser with
  `crypto.subtle.digest` and compares it against the worker index.
- `--check` compares the committed file with a fresh compilation and exits `5` when stale.

Manifests are hard-capped at **5 MiB**. Images are never embedded as Base64.

---

## 7. CLI Reference

```text
opendocs-compiler compile [dir] [options]
opendocs-compiler validate <file.arod>
opendocs-compiler hash <file>
opendocs-compiler init [dir]
opendocs-compiler divisions
```

| Flag | Effect |
| :--- | :--- |
| `--out <file>` | Manifest path (default `alri-opendocs.arod`). |
| `--ref <ref>` | Ref baked into GitHub URLs (default `$GITHUB_SHA`, then branch). |
| `--version <semver>` | Overrides detected version. |
| `--status <status>` | `stable`, `beta`, `alpha`, `rc`, `deprecated`. |
| `--updated-at <iso>` | Overrides `updated_at`. |
| `--repository <slug>` | Overrides the repository slug. |
| `--ownership <file>` | Reads ownership from an explicit `alri-responsibility.arord` (demo/monorepo). |
| `--tags <a,b>` | Overrides tags. |
| `--summary <text>` | Overrides the executive summary. |
| `--check` | Fails when the committed manifest is stale. |
| `--json` | Machine-readable compile output. |
| `--quiet` | Suppresses warnings. |

**Exit codes:** `0` success, `2` usage, `3` compile error, `4` invalid manifest, `5` out of date.

---

## 8. GitHub Actions Integration

Consumer repositories add `.github/workflows/opendocs.yml`:

```yaml
name: OpenDocs Compiler
on:
  push:
    branches: [main]
    paths: ["README.md", "DOCS.md", "docs/**", "package.json", "*.arappmanifest"]
permissions:
  contents: write
jobs:
  compile:
    uses: alrigroup/opendocs-compiler/.github/workflows/compile.yml@v1
```

The reusable workflow checks out the caller repository, checks out the compiler into
`.opendocs-compiler`, builds it, compiles the manifest and commits
`chore(docs): compile alri-opendocs.arod [skip ci]` with the organization noreply identity.

**Why the compiler repository must stay public (ARGLP):** GitHub does not allow a reusable workflow
stored in a private repository to be called from a public repository. Keeping
`opendocs-compiler` public with ARGLP is what makes `workflow_call` possible.

---

## 9. Security Model

| Control | Implementation |
| :--- | :--- |
| No raw HTML | mdast HTML nodes are dropped; only typed blocks are emitted. |
| URL allowlist | Images limited to `raw.githubusercontent.com` / `cdn.alrigroup.com`, HTTPS only. |
| Path traversal | Every referenced path is resolved inside the repository root and rejected otherwise. |
| Source refs validated | `source_ref` targets must exist as files/directories in the repository. |
| No secrets | The compiler needs no token and runs with the default `GITHUB_TOKEN`. |
| Deterministic diff | Generated manifest is the only write; CI commits nothing else. |

**Known limitation (schema 1.1.0):** inline links in paragraphs are flattened to their label. A
future `schema 1.2.0` will introduce inline runs (`text` / `code` / `link`) so the portal can render
links without accepting raw HTML. This is intentional: the current block model keeps the renderer
trivially safe.

---

## 10. Testing Strategy

| Suite | Coverage |
| :--- | :--- |
| `tests/metadata.test.ts` | Ownership parsing, normalization, fail-closed paths, version precedence. |
| `tests/markdown.test.ts` | Chapter/section mapping, blocks, callouts, images, `source_ref`, API endpoints, XSS and host-allowlist invariants. |
| `tests/schema.test.ts` | Strict validator plus AJV cross-check against the JSON Schema contract. |
| `tests/compile.test.ts` | End-to-end compilation, determinism, hash stability, pinned refs, provenance binding, failure paths. |
| `tests/arord.test.ts` | `.arord` grammar: magic, unknown field suggestions, duplicates, required fields, handles, lists. |
| `tests/ownership.test.ts` | Resolution precedence, digest binding, README header generation, `CODEOWNERS`, idempotency. |

---

## 11. Roadmap

1. `schema 1.2.0`: inline text runs (links, emphasis) with a strict discriminated union.
2. Incremental compilation cache keyed by file digest.
3. `--watch` mode for local authoring.
4. Manifest diff summary in pull requests (`opendocs-compiler diff`).
