# AGENTS.md: openapi-to-production (`o2p`)

## Purpose
`o2p` is a TypeScript code generator: one OpenAPI 3.x spec in, a regenerable full stack out (ASP.NET Core API, typed fetch client with Zod, TanStack Query hooks, Next.js server actions, xUnit/Vitest contract tests, Postman collection, docs, and a mock server). Unlike NSwag/openapi-generator, it parses the spec once into a normalized IR, runs pure generators over it, and writes through a hash-guarded writer, so regeneration never overwrites hand-written code. Deeper background: `SPEC.md` (design intent, partly aspirational), `docs/adr/ADR-001`…`ADR-005`, `.cursor/rules/project.mdc` (binding rules).

## Tech stack
- Node >= 20 for builds and tests; the CLI needs Node >= 22.18 (or 24) to load `o2p.config.ts` (CI e2e uses 24). pnpm 9.15 (`packageManager`), Turborepo 2, TypeScript 5.7 (`strict`, ES2022, `module`/`moduleResolution: NodeNext`, ESM `"type": "module"`), Vitest 2.1.
- `@o2p/core`: zod 3, yaml. CLI: commander 12, @clack/prompts, picocolors, chokidar. Mock: fastify 5, @faker-js/faker 9, ajv.
- Generated .NET targets `net10.0` by default (`framework` option); CI e2e installs the .NET 10 SDK.

## Repo map
- `packages/core`: IR types + builder, spec loader, naming helpers, generator contract, pipeline (topo sort), `SafeWriter`, `defineConfig`.
- `packages/cli`: `o2p` binary (`init`, `generate`, `check`, `mock`, `lint`, `diff`), one file per command in `src/commands/`. Commands are registered in `src/program.ts` (`createProgram`, with commander `exitOverride`); `src/index.ts` only calls `runCli`. Tests in `tests/program.test.ts`.
- `packages/gen-dotnet` (`dotnet-api`): DTOs, FluentValidation validators, abstract controller bases + service interfaces, scaffolded controllers/services, `Program.cs`, `.csproj`. C# type mapping in `src/type-map.ts`.
- `packages/gen-ts-client` (`ts-client`): `types.ts`, `client.ts`, `index.ts`.
- `packages/gen-react` (`react-hooks`, depends on `ts-client`): `context.tsx`, per-tag hook files, query-key factories.
- `packages/gen-nextjs` (`nextjs`, depends on `ts-client`): `actions.ts`.
- `packages/gen-tests` (`tests`), `packages/gen-postman` (`postman`), `packages/gen-docs` (`docs`).
- `packages/mock-server`: `startMock(spec, opts)` / `fakeFromSchema` (Fastify).
- `examples/petstore`, `examples/ecommerce`: `openapi.yaml` fixtures plus an `o2p.config.ts` each (all 7 generators, output to `examples/<x>/generated/`, gitignored). CI e2e runs generate, check and `dotnet build` on the backend. Generated TS (client, hooks, Next actions, Vitest tests) was verified `tsc --strict` in a scratch project, not in CI. They contain no `package.json`.
- `examples/diff/v1.yaml`, `v2.yaml`: a small before/after pair for `o2p diff`.
- `e2e/e2e.test.ts`: dry-run of all 7 generators on the ecommerce spec (no network, no browser).
- `o2p.config.ts`: root dogfood config (ecommerce spec → `./generated/`, gitignored).
- Dependency direction: `core` ← every `gen-*` and `mock-server` ← `cli`. Generators never import each other; ordering comes from `dependsOn` names.

## Commands (run from repo root)
- Install: `pnpm install --frozen-lockfile` (never let it rewrite `pnpm-lock.yaml`).
- Build: `pnpm build` (turbo, `tsc` per package to `dist/`). Verified, about 2 min cold.
- Typecheck: `pnpm typecheck`. Verified, passes.
- Tests: `pnpm test` (`turbo run test test:e2e`: per-package `vitest run` plus the root `//#test:e2e` task for `e2e/`). Verified, passes. `pnpm exec vitest run` runs everything once from the root. Packages import siblings via `dist/`, so build first. Packages without tests use `vitest run --passWithNoTests`.
- Lint: `pnpm lint` is a no-op (no package defines a `lint` script). No ESLint config exists.
- Format: `pnpm format` runs `prettier --write` over the whole repo. With no Prettier config it reformats many files, so scope it to the files you touched.
- CLI (after build): `pnpm o2p generate --dry-run` (uses root `o2p.config.ts`) and `pnpm o2p lint examples/petstore/openapi.yaml` (verified on Node 25). `.ts` configs load through native `import()`, which needs a Node with TS type-stripping. On older Node, `generate` silently falls back to an empty config. `pnpm o2p mock --spec <file> --port 4010`, `check`. `pnpm o2p diff examples/diff/v1.yaml examples/diff/v2.yaml` (verified: exit 1, suggests MAJOR). Flags: `--fail-on=breaking|none` (default `breaking`), `--json`.
- No benchmark scripts exist.

## Architecture and request flow
1. `loadSpec(path)` (`packages/core/src/loader/index.ts`) parses YAML/JSON and requires `openapi`/`swagger`, then calls `IrBuilder.build` (`src/ir/builder.ts`) to produce `ApiSpec` (`src/ir/types.ts`). Schemas are hoisted and PascalCased. Operations get their first tag (or `Default`) and a synthesized id if `operationId` is missing. Local `$ref`s on parameters, request bodies and responses are resolved (a cycle throws), path-level `parameters` are merged (operation-level wins per `in:name`), and `allOf` entries, `$ref`s included, are merged into one object (allOf cycles are skipped). `op.security` is the operation's own schemes, flattened; `op.securityRequirements` is the effective OR-of-ANDs list with the spec-wide `security` applied. `Schema` is a discriminated union on `kind`: `primitive | array | object | enum | union | ref`.
2. Config: `defineConfig({ input, generators, lint })` (`src/config/index.ts`). Each `generators` entry is a `ConfiguredGenerator` `{ generator, options, outDir }`, produced by a package's default-export factory such as `react({ out })`.
3. `runPipeline(cfg, spec)` (`src/pipeline/run.ts`) runs `topoSort` + `toLayers` (`topo-sort.ts`, keyed by `Generator.name`, errors on cycles or missing deps). Layers run in parallel. For each generator it does `optionsSchema.parse(options)` → `generate(ctx)` → `GeneratedFile[]`, resolves paths against `outDir`, then asserts no path collisions (case-insensitive).
4. Unless `dryRun`, `writeAll` → `safeWrite` (`src/writer/safe-write.ts`). `kind: 'generated'` files get an `o2p-hash:<sha256-16>` first-line header (`//` for .cs/.ts/.tsx/.js/.jsx/.mjs/.cjs, `/* */` for .css, `<!-- -->` for .html/.md, `#` for .yaml/.yml; `.json` gets none; any other extension throws, and `writeAll` checks all files before writing any) and are overwritten only if the body hash is still intact (otherwise `conflict`, unless `--force`). CRLF is normalized to LF before hashing and comparing (`safeWrite`, and `matchesGenerated` used by `o2p check`), and `.gitattributes` keeps the repo LF. JSON ownership uses a sidecar `<file>.o2p-hash` holding the hash of the last generated content: a hand-edited JSON, or one with no sidecar, is a `conflict` too (reason `user-modified` / `no-header`). `kind: 'scaffold'` files are written once and then skipped.
5. The .NET split (ADR-003): `Controllers/Generated/*ControllerBase.cs` + `Services/Generated/I*Service.cs` are `generated`. `Controllers/*Controller.cs` + `Services/*Service.cs` are `scaffold` and owned by the user.

## Conventions observed
- Generator contract (`packages/core/src/types/index.ts`): `Generator<TOpts> { name, dependsOn?, optionsSchema: z.ZodType, generate(ctx) }`, wrapped in `defineGenerator`. Each package exports `XxxOptionsSchema` + `XxxOptions` (zod) and a default factory returning `{ generator, options, outDir: options.out }`.
- Generators are pure: no fs, no network, only the IR (never raw OpenAPI). Output is built with template strings (no template engine; `handlebars` was removed). Paths are relative to `outDir`. Group by `op.tag`, name via `pascal`/`camel`/`kebab`/`sanitizeIdentifier` from `@o2p/core`.
- Output must be deterministic: no timestamps, stable ordering, LF.
- Relative imports use the `.js` suffix (NodeNext). Use named exports (default export only for generator factories/config). Keep files small (most are under 250 lines).
- Errors: plain `throw new Error(...)` in core. CLI commands catch, print with picocolors, and `process.exit(code)` (lint error = 2, check drift = 1, diff breaking = 1 unless `--fail-on=none`, diff load error = 3, commander usage error = 3, `--help`/`--version` = 0).
- Tests: `packages/<pkg>/tests/*.test.ts` with Vitest `describe/it/expect`. Generator tests `loadSpec` an `examples/*/openapi.yaml`, call `generator.generate` with a no-op `Logger`, and assert with `toContain`. Writer tests use `fs.mkdtemp` temp dirs. There are no snapshot/golden files yet.
- Rules (`.cursor/rules/project.mdc`): no `any` (use `unknown` + narrowing), TSDoc on public functions, tests in the same change. Existing code (`packages/cli/src/commands/*`, emitted hook code) still uses `any`. Don't copy that.

## Where to change X
- **Add a generator**: create `packages/gen-<name>/` mirroring `packages/gen-postman` (`package.json` with `build/typecheck/test`, `tsconfig.json` extending `../../tsconfig.base.json`, `src/index.ts`). Add it to root `package.json` devDependencies (`workspace:*`), `packages/cli/package.json` if the CLI needs it, `o2p.config.ts`, and `e2e/e2e.test.ts`. Add `tests/<name>.test.ts`. Adding a workspace package changes the lockfile, so ask first.
- **Change generated C#/TS output**: edit the string builders in that package's `src/index.ts` (C# types in `packages/gen-dotnet/src/type-map.ts`). Pick `kind` deliberately: changing `scaffold` ↔ `generated` changes user-ownership semantics.
- **Support a new OpenAPI construct**: extend `ApiSpec`/`Schema` in `packages/core/src/ir/types.ts`, normalize it in `ir/builder.ts`, add a case in `packages/core/tests/ir.test.ts`, then handle the new `kind` in every generator's switch plus `mock-server`'s `fakeFromSchema`.
- **Add/modify a CLI command**: `packages/cli/src/commands/<cmd>.ts` + register it in `packages/cli/src/program.ts` (commander).
- **Regeneration/conflict behavior**: `packages/core/src/writer/safe-write.ts` + `packages/core/tests/writer.test.ts`.
- **Breaking-change rules (`o2p diff`)**: `packages/core/src/diff/` (`spec-diff.ts` walks operations, `schema-diff.ts` walks schemas, `union-match.ts` pairs union variants by `$ref` → discriminator → type/position, `security-diff.ts` compares security alternatives, `rules.ts` holds the `RULE_SEVERITY` table). Severity depends on direction: rules that differ by direction are prefixed `request-`/`response-` (see the comment on `RULE_SEVERITY`). Response widenings (new enum value or variant, nullable added, field made optional) are `breaking`; there is no warning level. Tests: `packages/core/tests/diff.test.ts` (inline specs) and `diff-fixtures.test.ts` (YAML pairs in `tests/fixtures/diff/<case>/old.yaml|new.yaml`). The CLI is `packages/cli/src/commands/diff.ts`.
- **Add a test**: `packages/<pkg>/tests/<thing>.test.ts`. It is picked up automatically by the root `vitest.config.ts` include (`tests/**` when run per package). If the package had no tests before, drop `--passWithNoTests` from its `test` script.

## Guardrails
- Do not edit `pnpm-lock.yaml`, `dist/`, `.turbo/`, `generated/`, or `node_modules/`. Don't add dependencies without justification (`project.mdc`).
- Public contract, do not break: `@o2p/core` exports (`Generator`, `GeneratedFile`, `FileKind`, `ApiSpec`, `defineGenerator`, `defineConfig`, `runPipeline`, `loadSpec`). Also the `o2p-hash:` header format, the `<file>.o2p-hash` sidecar, generator `name` strings (used by `dependsOn`), CLI flags, and exit codes.
- Fixed: the CI e2e job now matches the examples (generate, check, `dotnet build`). `handlebars` and `@apidevtools/swagger-parser` were removed as unused.
- Known gaps in `o2p diff`: only the first content type per request/response is in the IR, so only that one is compared. Loosened request constraints are not reported. Removing an optional response field is classed non-breaking.
- `o2p mock` does no request validation (ajv was removed as unused). `o2p check` compares exact file text for generated files and skips scaffold files. The `docs` HTML is self-contained (no external spec file). The vitest `tests` output needs `clientImport` set to the client's path relative to the tests folder.
- Before finishing: `pnpm build && pnpm typecheck && pnpm test`. CI runs `pnpm turbo run lint typecheck test test:e2e build`.

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->
