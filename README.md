# openapi-to-production: generate production code from OpenAPI for TypeScript

[![CI](https://github.com/almas-codes/openapi-to-production/actions/workflows/ci.yml/badge.svg)](https://github.com/almas-codes/openapi-to-production/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

`o2p` is a TypeScript code generator that turns one OpenAPI 3 spec into an ASP.NET Core API, a typed fetch client with Zod schemas, TanStack Query v5 hooks, Next.js Server Actions, contract tests, a Postman collection, and API docs. It also classifies breaking changes between two spec versions, so you can gate pull requests on them.

## Features

| Output | What you get | Generator name |
| --- | --- | --- |
| ASP.NET Core backend | DTO records, abstract `*ControllerBase` and `I*Service` (regenerated), plus scaffolded `*Controller` and `*Service` you own, FluentValidation validators, `Program.cs`, `.csproj` (targets `net10.0`) | `dotnet` |
| TypeScript client | `types.ts`, a fetch-based `client.ts` with `ApiError` and optional Zod schemas | `ts-client` |
| React hooks | TanStack Query v5 `useQuery` / `useMutation` hooks per tag, query-key factories, `ApiProvider` context | `react` |
| Next.js | `'use server'` Server Action wrappers around the client | `nextjs` |
| Contract tests | xUnit `WebApplicationFactory` tests (source only, you add the test project) and Vitest client tests | `tests` |
| Postman | Collection grouped by tag, plus an environment file | `postman` |
| Docs | `API.md` endpoint table and a self-contained `index.html` endpoint table | `docs` |
| Mock server | Fastify server with faker-generated responses (`o2p mock`) | `o2p mock` |
| Breaking-change detection | `o2p diff old.yaml new.yaml` with a semver bump suggestion and `--fail-on` for CI | `o2p diff` |

Other CLI commands: `o2p generate` (with `--dry-run`, `--force`, `--watch`), `o2p check` (drift detection), and `o2p lint` (spec quality rules).

Generated files carry an `o2p-hash` header. Regeneration overwrites a file only while its body still matches that hash. Scaffold files are written once and then skipped on every later run, unless you pass `--force`, which overwrites them too. See [ADR-002](docs/adr/ADR-002-generated-vs-scaffold-files.md).

## Why

- **Regenerate without losing work.** Hand edits to generated files produce a conflict instead of a silent overwrite. Controllers and services are scaffolded once and then belong to you ([safe writer](packages/core/src/writer/safe-write.ts)).
- **One spec, one parse.** The spec is normalized once into an intermediate representation, and each generator is a pure function over it ([ADR-001](docs/adr/ADR-001-ir-first-design.md), [ADR-004](docs/adr/ADR-004-pure-generators.md)).
- **Breaking changes are a CI check.** `o2p diff` tells you whether a spec change needs a major version.
- **Deterministic output.** No timestamps and stable ordering, so diffs in generated code are meaningful.

## Why it's the right choice

- **One config, seven generators.** `o2p generate` builds the ASP.NET Core backend, TypeScript client, React hooks, Next.js Server Actions, contract tests, Postman collection and docs from the same spec, so you keep one OpenAPI file instead of several hand-synced copies.
- **Hand edits are caught.** `o2p check` compares each generated file with what the generator would produce and exits with code 1 on any drift, so CI can fail when someone edits generated code by hand.
- **Regeneration keeps your code.** Generated files carry an `o2p-hash` header and are rewritten only while that hash still matches. Controllers and services are scaffolded once and skipped on later runs.
- **Breaking changes are direction-aware.** `o2p diff` applies different rules to requests and responses, suggests a MAJOR, MINOR or PATCH bump, and with `--fail-on=breaking` exits with code 1 so a pull request can be gated on it.
- **Output is deterministic.** The generators write no timestamps and keep a stable order, so a diff in generated code reflects a change in the spec.

## How it compares

| Tool | What it is | Pick it instead when |
| --- | --- | --- |
| [OpenAPI Generator](https://openapi-generator.tech) | Code generator with templates for many languages and frameworks, on both the client and server side. | You need clients or servers in languages or frameworks that o2p does not generate. |
| [Kiota](https://learn.microsoft.com/openapi/kiota/) | Microsoft's generator for typed API clients, including C#, Go, Java, Python and TypeScript. | You need the same typed client in several languages and do not need a backend, tests or docs. |
| [openapi-typescript](https://openapi-ts.dev) | Generates TypeScript types from an OpenAPI document. It does not generate a runtime client. | You want only the types and will write your own fetch code. |
| [Orval](https://orval.dev) | Generates TypeScript clients, React Query or SWR hooks, Zod schemas and MSW mocks. | You want a TypeScript frontend client and hooks and do not need the ASP.NET Core backend, Postman collection or breaking-change checks. |

OpenAPI Generator and Kiota cover more languages, and OpenAPI Generator and Orval have larger user communities than this project. `o2p` focuses on TypeScript output, with an ASP.NET Core backend, and it is not yet published to npm.

## Key facts

| Item | Value |
| --- | --- |
| Node.js | 22.18 or newer for the CLI, which loads `o2p.config.ts`. The root `package.json` declares Node 20 or newer for builds. |
| pnpm | 9.15 (`packageManager` in `package.json`) |
| Tests | 51 passing with `pnpm test`, after `pnpm build` |
| License | MIT |
| OpenAPI version | 3.x. The loader requires an `openapi` or `swagger` root field and does not check the version number. |

## Who it is for

- Teams that write an OpenAPI spec first and want the ASP.NET Core API, the TypeScript client and the React hooks kept in step with it.
- Teams that want CI to fail on breaking API changes, without a hosted service.
- Developers who want to regenerate code without losing the controller and service code they wrote.

## Quick start

`o2p` is not published to npm yet. Run it from a clone of this repository.

Prerequisites: Node.js 22.18 or newer (the CLI loads `o2p.config.ts` with native TypeScript support), pnpm 9.15, and the .NET 10 SDK if you want to build the generated backend.

```powershell
git clone https://github.com/almas-codes/openapi-to-production.git
cd openapi-to-production
pnpm install --frozen-lockfile
pnpm build
pnpm o2p generate --config examples/petstore/o2p.config.ts
pnpm o2p check --config examples/petstore/o2p.config.ts
pnpm o2p diff examples/diff/v1.yaml examples/diff/v2.yaml
```

Verified output on this repository:

```text
✔ Generation complete: 13 created, 0 updated, 5 unchanged, 0 conflicts.
✔ All generated code is in sync with OpenAPI specification.
```

Run the generate command again and every file is reported as unchanged, with no conflicts. Edit a generated file, and `check` exits with code 1.

## Example

[`examples/petstore/openapi.yaml`](examples/petstore/openapi.yaml) defines three operations on `/pets` and `/pets/{petId}`. [`examples/petstore/o2p.config.ts`](examples/petstore/o2p.config.ts) runs all seven generators on it. Output goes to `examples/petstore/generated/`, which is gitignored.

Generated server base class, from `generated/backend/Controllers/Generated/PetsControllerBase.cs`:

```csharp
[ApiController]
[Route("api/[controller]")]
public abstract class PetsControllerBase : ControllerBase
{
    protected readonly IPetsService Service;
    protected PetsControllerBase(IPetsService service) => Service = service;

    [HttpGet("pets")]
    public virtual async Task<ActionResult<IReadOnlyList<Pet>>> ListPets([FromQuery] int? limit, CancellationToken ct = default)
    {
        var result = await Service.ListPetsAsync(limit, ct);
        return Ok(result);
```

Generated Postman collection, from `generated/postman/collection.json`, is valid JSON. Each request gets a `{{baseUrl}}` URL, query parameters, and a status-code test.

Generated hook, from `generated/frontend/api/hooks/pets.ts`:

```ts
export function useListPets(params?: any, options?: Omit<UseQueryOptions<any, ApiError>, 'queryKey' | 'queryFn'>) {
  const api = useApi();
  return useQuery({
    queryKey: petsKeys.list(params),
    queryFn: () => (api.pets as any).listPets(params),
    ...options,
  });
}
```

The hooks are loosely typed (`any`) in this version. Tightening them is on the [roadmap](#roadmap).

Both examples compile. In a scratch project with React 18, TanStack Query 5, and Zod 3, `tsc` in `strict` mode passes on the generated client, hooks, Server Actions, and Vitest tests. `dotnet build` passes on both generated backends.

## Breaking-change detection

```powershell
pnpm o2p diff examples/diff/v1.yaml examples/diff/v2.yaml
```

Real output for the two example specs:

```text
🚨 Breaking changes (3):
  - [operation-removed] DELETE /pets/{petId}: operation DELETE /pets/{petId} removed
  - [parameter-required] GET /pets > parameter query:owner: new required parameter 'owner' (query)
  - [request-enum-value-removed] GET /pets > parameter query:status: enum value 'sold' removed

✨ Non-breaking changes (5):
  - [response-enum-value-removed] GET /pets > response 200[].status: enum value 'sold' removed
  - [response-field-added] GET /pets > response 200[].weight: field 'weight' added to response
  - [response-enum-value-removed] GET /pets/{petId} > response 200.status: enum value 'sold' removed
  - [response-field-added] GET /pets/{petId} > response 200.weight: field 'weight' added to response
  - [request-field-added] POST /pets > request body.vaccinated: optional field 'vaccinated' added to request

📝 Documentation-only changes (2):
  - [summary-changed] GET /pets: operation summary changed
  - [info-changed] info: version changed from 1.0.0 to 1.1.0

Suggested version bump: MAJOR
```

Severity by rule:

| Severity | Rules |
| --- | --- |
| Breaking | `path-removed`, `operation-removed`, `response-status-removed`, `parameter-required` (new required parameter, or optional made required), `request-body-required`, `request-content-type-changed`, `request-field-required` (new required request field, or optional made required), `request-constraint-tightened` (smaller `maxLength`/`maximum`/`maxItems`, larger `minLength`/`minimum`/`minItems`, new or changed `pattern`), `request-nullable-removed`, `request-enum-value-removed`, `request-union-variant-removed`, `response-body-removed`, `response-content-type-changed`, `response-field-removed` (required field only), `response-field-optional` (required field made optional), `response-nullable-added`, `response-enum-value-added`, `response-union-variant-added`, `type-changed`, `security-alternative-removed`, `security-scheme-added` |
| Non-breaking | `operation-added`, `parameter-added`, `parameter-removed`, `request-body-added`, `request-body-removed`, `request-field-added`, `request-field-removed`, `request-nullable-added`, `request-enum-value-added`, `request-union-variant-added`, `response-status-added`, `response-body-added`, `response-field-added`, `response-optional-field-removed`, `response-nullable-removed`, `response-enum-value-removed`, `response-union-variant-removed`, `security-alternative-added`, `security-scheme-removed` |
| Documentation | `operation-deprecated`, `summary-changed`, `info-changed` |

Direction decides enum, union and `nullable` rules. A request is read by the server, so accepting less (a removed enum value or variant) breaks clients that send it. A response is read by the client, so returning more (a new enum value or variant, `null`, a missing field) breaks clients that handle every case, such as an exhaustive `switch`. There is no separate warning level: those response changes count as breaking and suggest `MAJOR`. Use `--fail-on=none` if you only want the report.

Union variants are matched by `$ref` name, then by discriminator value, then by type and position, and each matched pair is compared field by field. Security is compared as alternatives (any one of them grants access), each a set of schemes that must all be present, with the spec-wide `security` applied to operations that set none. `$ref`s to parameters, request bodies and responses, path-level parameters, and `allOf` entries are resolved before comparing. A schema shared by several operations is reported at each of them.

The suggested bump follows semver: any breaking change means `MAJOR`, otherwise additions mean `MINOR`, otherwise documentation-only changes mean `PATCH`. The rule table lives in [`packages/core/src/diff/rules.ts`](packages/core/src/diff/rules.ts).

Known gaps: only the first content type of a request or response is compared. Loosened request constraints are not reported.

Flags:

- `--fail-on=breaking` (default): exit code 1 when a breaking change exists.
- `--fail-on=none`: report only, always exit 0 unless a spec fails to load (exit 3).
- `--json`: print the report as JSON on stdout, for example to post as a PR comment.

Exit codes: 0 no breaking changes (or `--fail-on=none`), 1 breaking changes found, 3 a spec failed to load or the command line is invalid (unknown option, missing argument, bad `--fail-on` value). `--help` and `--version` exit 0.

## CI usage

Gate pull requests on breaking changes against the spec on `main`:

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
- uses: pnpm/action-setup@v4
- uses: actions/setup-node@v4
  with:
    node-version: 24
    cache: pnpm
- run: pnpm install --frozen-lockfile && pnpm build
- run: git show origin/main:openapi.yaml > /tmp/old.yaml
- run: pnpm o2p diff /tmp/old.yaml openapi.yaml --fail-on=breaking
- run: pnpm o2p check --config o2p.config.ts
```

This repository's own CI runs the same generator flow for both examples. It generates code, runs `o2p check`, and runs `dotnet build` on the generated backend. See [`.github/workflows/ci.yml`](.github/workflows/ci.yml).

## Configuration

A config file is a `defineConfig` call that lists generators. Each generator factory returns the generator, its options, and its output folder.

```ts
import { defineConfig } from '@o2p/core';
import dotnet from '@o2p/gen-dotnet';
import tsClient from '@o2p/gen-ts-client';
import tests from '@o2p/gen-tests';

export default defineConfig({
  input: './openapi.yaml',
  generators: [
    dotnet({ out: './generated/backend', namespace: 'Acme.Api' }),
    tsClient({ out: './generated/frontend/api', zod: true }),
    tests({
      out: './generated/tests',
      target: 'both',
      clientImport: '../frontend/api/client.js', // path to the client, relative to the tests folder
    }),
  ],
  lint: { requireOperationIds: true, noDuplicateOperationIds: true },
});
```

Options per generator are in each package's `src/index.ts` (zod schemas such as `DotnetOptionsSchema`). Start with the examples: [`examples/petstore/o2p.config.ts`](examples/petstore/o2p.config.ts) and [`examples/ecommerce/o2p.config.ts`](examples/ecommerce/o2p.config.ts).

Packages: [`core`](packages/core), [`cli`](packages/cli), [`gen-dotnet`](packages/gen-dotnet), [`gen-ts-client`](packages/gen-ts-client), [`gen-react`](packages/gen-react), [`gen-nextjs`](packages/gen-nextjs), [`gen-tests`](packages/gen-tests), [`gen-postman`](packages/gen-postman), [`gen-docs`](packages/gen-docs), [`mock-server`](packages/mock-server).

## FAQ

**How do I generate a Postman collection from OpenAPI?**
Add `postman({ out: './generated/postman', name: 'My API' })` to the generators in `o2p.config.ts` and run `o2p generate`. The output is `collection.json` (Postman v2.1) and `environment.json`. Both are plain JSON with no header, so a hand-edited file is reported as a conflict instead of being overwritten.

**How do I detect breaking changes between two OpenAPI specs in CI?**
Run `o2p diff old.yaml new.yaml --fail-on=breaking` in the pipeline. It exits with code 1 when a breaking change exists. Add `--json` to get a machine-readable report. See [Breaking-change detection](#breaking-change-detection).

**Can I regenerate code without overwriting my changes?**
Yes. Generated files carry an `o2p-hash` header, and regeneration skips any file whose body no longer matches it. Use `--force` to overwrite anyway. Scaffold files (controllers and services in the backend) are written once and skipped on later runs, but `--force` overwrites them as well.

**Does o2p generate a mock server?**
`o2p mock --spec openapi.yaml --port 4010` starts a Fastify server that returns faker-generated data for each operation. It does not validate requests yet. Send an `x-mock-status` header (for example `404`) to get a documented response with that status, if the spec defines one.

**Does the generated .NET code compile?**
The backend is built with `dotnet build` in CI for the two examples. The contract tests under `tests/dotnet` are source files only. Add an xUnit test project that references the generated backend to run them.

**Which OpenAPI versions are supported?**
The loader and all tests use OpenAPI 3.x documents (the root field `openapi:`), in YAML or JSON.

**Is the generated client typed with Zod?**
With `tsClient({ zod: true })`, `client.ts` and `types.ts` include Zod schemas. The hooks in `gen-react` and the Server Actions are typed with `any` in this version.

## Roadmap

- Request validation in `o2p mock` (the mock is currently responses only).
- Stronger types in React hooks and Server Actions (replace `any`).
- Emit `[JsonDerivedType]` for union schemas in the .NET generator.
- Scaffold an xUnit test project for the generated contract tests.
- Publish the CLI to npm.

## License

[MIT](LICENSE) © 2026 Almas Khan
