import { defineConfig } from '@o2p/core';
import dotnet from '@o2p/gen-dotnet';
import tsClient from '@o2p/gen-ts-client';

// CI e2e job: `o2p generate`, `o2p check`, then `dotnet build` on the generated backend.
export default defineConfig({
  input: './examples/ecommerce/openapi.yaml',
  generators: [
    dotnet({ out: './examples/ecommerce/generated/backend', namespace: 'Commerce.Api' }),
    tsClient({ out: './examples/ecommerce/generated/client', zod: true }),
  ],
});
