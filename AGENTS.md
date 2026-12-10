# AGENTS.md — AI Agent Guidance & Repository Rules

> **Target Audience**: Autonomous AI Agents (Antigravity, Claude Code, Cursor, Copilot) & Engineers.
> **Repository**: `alrigroup/opendocs-compiler`
> **Visibility**: Public (ARGLP)
> **Asset Owner**: ALRI Group | **Engineering**: ALRI Development
> **License**: ARGLP

---

## 1. Project Mission & Identity

`opendocs-compiler` compiles ALRI GROUP public repository documentation into the strict
`alri-opendocs.arod` JSON manifest consumed by the OpenDocs portal.

- Runs in **GitHub Actions** (`workflow_call`) and on developer machines. No network access,
  no listening ports, no secrets.
- Normative contract: `schema/arod.schema.json`. TypeScript mirror: `src/core/types.ts`.
- Canonical divisions: `schema/divisions.json`.
- Full architecture and rules: `DOCS.md`.

**This repository is public. Never reference private repositories, internal URLs, credentials or
private infrastructure in code, comments, tests, documentation or commit messages.**

---

## 2. Essential Commands

```bash
npm ci                 # install (lockfile is committed)
npm run check          # tsc --noEmit (must be zero errors)
npm test               # Vitest suite (must be 100% green)
npm run build          # tsc -> dist/
npm run lint:schema     # validates schema/*.json parse
node dist/cli.js compile tests/fixtures/repo --out /tmp/out.arod
```

CI gate: `npm run check` + `npm test` + `npm run build` + `npm run lint:schema`.

---

## 3. The "NEVER" List

- ❌ NEVER commit `node_modules/`, `dist/`, coverage output, `.env`, logs or editor state.
- ❌ NEVER edit a generated `alri-opendocs.arod` by hand. Fix the source and recompile.
- ❌ NEVER edit the generated ownership line in `README.md` or the generated `CODEOWNERS` by hand.
  Change `alri-responsibility.arord`, then run `opendocs-compiler ownership write`.
- ❌ NEVER bypass the `.arord` parser: no ad-hoc regex ownership parsing, no silent fallback for an
  unknown field. Unknown keys must fail with the line number.
- ❌ NEVER allow raw HTML into the manifest. `html` mdast nodes are dropped, not sanitized.
- ❌ NEVER introduce `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function` or equivalent on the consumer side; this repository must not normalize unsafe content.
- ❌ NEVER broaden the image allowlist (`raw.githubusercontent.com`, `cdn.alrigroup.com`) or permit non-HTTPS URLs.
- ❌ NEVER accept a division string that is not in `schema/divisions.json`.
- ❌ NEVER make output non-deterministic (timestamps from `Date.now()` in the default path, unordered maps, random ids).
- ❌ NEVER add a dependency for something the Node standard library already provides.
- ❌ NEVER weaken `tests/` to make a failing change pass.

---

## 4. Code Style & Architectural Invariants

- **Language**: TypeScript `~5.7`, `strict`, `noUnusedLocals`, `noUnusedParameters`, ESM (`NodeNext`), Node.js 20+.
- **Runtime purity**: no native modules, no `node-gyp`, no child processes except the `git` reads in `src/core/git.ts`.
- **File header**: every `.ts` file starts with the ALRI copyright header used across this repository.
- **Schema-first**: any change to the document shape requires updating, in the same commit:
  1. `schema/arod.schema.json`
  2. `src/core/types.ts`
  3. `src/core/schema.ts`
  4. `src/core/serialize.ts` (canonical key order)
  5. `tests/schema.test.ts`
- **Failure policy**: compile errors must be actionable, carry a stable `E_*` code and use
  `CompilerError`. Silent data loss is forbidden — unknown constructs produce warnings.
- **Determinism**: identical inputs must produce identical bytes and therefore identical SHA-256.

---

## 5. Git & Commit Protocol

- Conventional Commits: `feat(compiler): …`, `fix(markdown): …`, `docs(manual): …`, `test(schema): …`.
- Work on `feature/*`, `fix/*` or `docs/*`; `main` is protected.
- Identity is enforced: `263267091+alexsanderalri@users.noreply.github.com`.
- Do not commit generated manifests from this repository; consumers commit their own.
