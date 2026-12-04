# Contributing to openapi-to-production (`o2p`)

Thank you for your interest in contributing to `o2p`! We welcome contributions of all sizes.

## Development Setup

1. Prerequisites:
   - Node.js 22.18+ (or 24). The CLI loads `o2p.config.ts` through native TypeScript type stripping, so older Node versions silently fall back to an empty config.
   - pnpm 9.15 (`packageManager` in `package.json`; `corepack enable` picks it up).
   - .NET 10 SDK (the generated backends target `net10.0`; needed for the e2e job and `dotnet build` on generated output).

2. Clone and install:
   ```bash
   git clone https://github.com/almas-codes/openapi-to-production.git
   cd openapi-to-production
   pnpm install --frozen-lockfile
   ```

3. Build and test (packages import their siblings from `dist/`, so build first):
   ```bash
   pnpm build
   pnpm typecheck
   pnpm test
   ```

4. Try the CLI on the examples:
   ```bash
   pnpm o2p generate --config examples/petstore/o2p.config.ts
   pnpm o2p check --config examples/petstore/o2p.config.ts
   pnpm o2p diff examples/diff/v1.yaml examples/diff/v2.yaml
   ```

## Writing a Custom Generator

A generator is a `Generator<TOpts>` object built with `defineGenerator`. It takes the normalized `ApiSpec` (see `packages/core/src/ir/types.ts`), never the raw OpenAPI document, and returns `GeneratedFile[]`. Generators do no file I/O and no network calls; the pipeline and the safe writer do the writing.

```typescript
import { z } from 'zod';
import { defineGenerator, type GeneratedFile, type GeneratorContext } from '@o2p/core';

export const SummaryOptionsSchema = z.object({
  out: z.string(),
});
export type SummaryOptions = z.infer<typeof SummaryOptionsSchema>;

// Each package default-exports a factory. The factory returns the three fields
// that `defineConfig({ generators: [...] })` expects.
export default function summary(options: SummaryOptions) {
  return {
    generator: defineGenerator({
      name: 'custom-summary', // used by `dependsOn` in other generators, so keep it stable
      optionsSchema: SummaryOptionsSchema,
      async generate(ctx: GeneratorContext<SummaryOptions>): Promise<GeneratedFile[]> {
        const { spec } = ctx;
        const content = `# API Summary: ${spec.info.title}\n\nTotal operations: ${spec.operations.length}\n`;
        return [{ path: 'SUMMARY.md', content, kind: 'generated' }];
      },
    }),
    options,
    outDir: options.out,
  };
}
```

Use it in a config:

```typescript
import { defineConfig } from '@o2p/core';
import summary from './summary.js';

export default defineConfig({
  input: './openapi.yaml',
  generators: [summary({ out: './generated/summary' })],
});
```

Rules that keep output trustworthy:

- **Deterministic output.** No timestamps, stable ordering, LF line endings.
- **Pick `kind` on purpose.** `generated` files are overwritten on regeneration while their hash header still matches. `scaffold` files are written once and then belong to the user.
- **Paths are relative to `outDir`.** The pipeline rejects two files that resolve to the same path.
- **Tests go with the change.** Add `packages/<pkg>/tests/<name>.test.ts` with Vitest. Load an `examples/*/openapi.yaml` with `loadSpec` and assert on the output.
