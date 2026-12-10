# ALRI Open Responsibility Document — `.arord` (format 1)

*Normative specification for `alri-responsibility.arord`.*

---

## 1. Purpose

`.arod` answers **what** a project documents. `.arord` answers **who is accountable** for it:
the legal asset owner, the division, the team, its accountable lead, the maintainers who may
approve changes, and the security contact.

It is the canonical source. Everything else is derived:

| Artifact | Consumer | Derived from `.arord` |
| :--- | :--- | :--- |
| `> **Company:** ...` header in `README.md` | humans reading on GitHub | yes, generated |
| `CODEOWNERS` | GitHub review routing | yes, generated |
| `metadata.team`, `metadata.lead` in `alri-opendocs.arod` | OpenDocs portal | yes, at compile time |
| `source.ownership.sha256` in `alri-opendocs.arod` | integrity binding | yes, digest of the record |

---

## 2. Location and name

```text
<repository-root>/alri-responsibility.arord
```

The name is fixed. The compiler does not search for it; a record anywhere else must be passed
explicitly with `--ownership`, and the manifest then records the file name it actually hashed.

---

## 3. Grammar

```abnf
document  = magic 1*(line)
magic     = "ALRI-OPEN-RESPONSIBILITY SP version LF"
version   = "1"
line      = comment / blank / field
comment   = *WSP "#" *VCHAR LF
blank     = *WSP LF
field     = key ":" *WSP value *WSP LF
key       = ALPHA *( ALPHA / DIGIT / "-" )
value     = 1*( VCHAR / WSP )
```

Rules:

1. The first line must be exactly `ALRI-OPEN-RESPONSIBILITY 1`. No BOM, no leading whitespace.
2. Lines are LF or CRLF; a trailing newline is optional.
3. `#` starts a comment **only** at the beginning of a line. A `#` inside a value is literal.
4. There is no quoting, escaping, nesting, indentation, typing or anchors. Values are strings.
5. Unknown keys, duplicated keys and empty values fail closed with a line number.

Two deliberate consequences:

- A typo such as `liscence: ARGLR` is a hard error that suggests `license`, instead of the
  silent null that YAML would give.
- The format cannot grow a second interpretation. Anything richer needs format version 2.

---

## 4. Fields

| Key | Required | Format | Meaning |
| :--- | :---: | :--- | :--- |
| `repository` | yes | `^[a-zA-Z0-9._-]{1,100}$` | Repository name. Must match the repository the file lives in (case-insensitive). |
| `company` | yes | asset owner, case-insensitive | Legal owner of the assets. Must equal `asset_owner` in `schema/divisions.json` (`ALRI Group`). |
| `division` | yes | canonical division name | Engineering/product division. Must resolve against `schema/divisions.json`. |
| `license` | yes | `ARGNL` \| `ARGLP` \| `ARGLFU` \| `ARGLR` | License of the repository. |
| `team` | yes | `^[a-z0-9][a-z0-9-]{1,47}$` | Stable team slug. This is the identifier the portal groups by. |
| `team-name` | yes | 1–80 chars | Human spelling of the team. Goes into `metadata.team`. |
| `lead` | yes | GitHub handle, optional `@` | Accountable person. Must also appear in `maintainers`. |
| `maintainers` | no | comma-separated handles | People who may approve merges and publish releases. Defaults to `[lead]`. |
| `reviewers` | no | comma-separated handles | People expected to review without merge authority. |
| `security` | no | e-mail | Private vulnerability reporting address. |
| `status` | no | `stable` \| `beta` \| `alpha` \| `rc` \| `deprecated` | Overrides the README/version-derived status. |
| `since` | no | `YYYY-MM-DD` | Date the current ownership took effect. |
| `note` | no | ≤ 280 chars | Free-form clarification. Not rendered as HTML. |

Handle grammar (`lead`, `maintainers`, `reviewers`): `^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$`,
i.e. GitHub usernames: alphanumeric, single inner hyphens, never leading/trailing hyphen.

---

## 5. Example

```text
ALRI-OPEN-RESPONSIBILITY 1

# Canonical ownership record for this repository.
# The README.md header and CODEOWNERS are generated from this file.

repository: opendocs.web
company: ALRI Group
division: ALRI Development
license: ARGLR

team: core-infrastructure
team-name: Core Infrastructure
lead: @alexsanderalri
maintainers: @alexsanderalri
security: security@alrigroup.com
status: stable
since: 2026-12-10
```

Generated README line:

```markdown
> **Company:** ALRI Group | **Division:** ALRI Development | **Team:** Core Infrastructure | **Lead:** @alexsanderalri | **License:** ARGLR
```

Generated `CODEOWNERS`:

```text
# Generated from alri-responsibility.arord by opendocs-compiler.
# Do not edit by hand: run `opendocs-compiler ownership write`.
* @alexsanderalri
```

---

## 6. CLI

```bash
opendocs-compiler ownership init . --lead <handle> --team <slug> --team-name "<name>"
opendocs-compiler ownership show .
opendocs-compiler ownership write .            # regenerate README header + CODEOWNERS
opendocs-compiler ownership write . --check    # fail when derived artifacts are stale
```

`ownership write --check` is the gate to run in CI: it exits `5` when the committed README
header or `CODEOWNERS` no longer match the record, without touching the working tree.

---

## 7. Binding to the manifest

`compile` reads the record, validates it and emits:

```json
"metadata": { "team": "Core Infrastructure", "lead": "alexsanderalri" },
"source": {
  "docs_ref": "<commit that last touched the docs>",
  "docs_updated_at": "2026-12-10T18:07:09.000Z",
  "ownership": {
    "path": "alri-responsibility.arord",
    "sha256": "789906cab8b2c1238164c4cae4e9d1782213513d9d55a1f15b05ac7f5f401db4"
  }
}
```

The digest lets any consumer prove which record produced the document. The manifest never
caches the record's prose, only its identity and hash, so rotating a maintainer cannot silently
change a document's meaning.

Everything in `source` is documentation-scoped and therefore deterministic: `metadata.updated_at`
and `docs_updated_at` move only when `README.md`, `DOCS.md`, `AGENTS.md` or `docs/` change. A
code-only commit does not invalidate `--check`.

---

## 8. Migration and enforcement

The legacy `> **Division:** ... | **Maintainer Team:** ... | **License:** ...` README header is
still accepted, with a deprecation warning, when no record exists. It carries no lead, no team
slug and no digest, so it cannot drive `CODEOWNERS` or the credits panel.

Enforcement is a product property, not a policy document: the OpenDocs worker refuses to index a
repository whose manifest has no `source.ownership.sha256`. Set
`OPENDOCS_REQUIRE_OWNERSHIP=0` during a migration window to publish such repositories flagged as
*unclaimed* instead.

---

## 9. Versioning

The magic line carries the format version. Adding, renaming or removing a field requires version
`2` and a parallel reader; unknown keys are rejected, so a v1 reader can never silently accept a
v2 record. The compiler ships the only implementation.

---

## 10. Non-goals

- **Not `CODEOWNERS`.** `CODEOWNERS` maps paths to reviewers and has its own syntax; it is an
  output of this file.
- **Not a service catalog.** No SLAs, on-call rotations, runbooks or dependencies live here.
- **Not a signature.** The record is covered by the manifest digest; signed manifests are future
  work.
