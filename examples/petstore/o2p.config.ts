import { defineConfig } from '@o2p/core';
import dotnet from '@o2p/gen-dotnet';
import tsClient from '@o2p/gen-ts-client';

// CI e2e job: `o2p generate`, `o2p check`, then `dotnet build` on the generated backend.
export default defineConfig({
  input: './examples/petstore/openapi.yaml',
  generators: [
    dotnet({ out: './examples/petstore/generated/backend', namespace: 'Petstore.Api' }),
    tsClient({ out: './examples/petstore/generated/client', zod: true }),
  ],
});
