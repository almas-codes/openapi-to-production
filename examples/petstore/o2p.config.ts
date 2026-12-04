import { defineConfig } from '@o2p/core';
import dotnet from '@o2p/gen-dotnet';
import tsClient from '@o2p/gen-ts-client';
import react from '@o2p/gen-react';
import nextjs from '@o2p/gen-nextjs';
import tests from '@o2p/gen-tests';
import postman from '@o2p/gen-postman';
import docs from '@o2p/gen-docs';

// CI e2e job: `o2p generate`, `o2p check`, then `dotnet build` on the generated backend.
export default defineConfig({
  input: './examples/petstore/openapi.yaml',
  generators: [
    dotnet({ out: './examples/petstore/generated/backend', namespace: 'Petstore.Api' }),
    tsClient({ out: './examples/petstore/generated/frontend/api', zod: true }),
    react({ out: './examples/petstore/generated/frontend/api/hooks', queryLib: 'tanstack-v5' }),
    nextjs({ out: './examples/petstore/generated/frontend/api/next', actions: true }),
    tests({
      out: './examples/petstore/generated/tests',
      target: 'both',
      namespace: 'Petstore.Api.Tests',
      clientImport: '../frontend/api/client.js',
    }),
    postman({ out: './examples/petstore/generated/postman', name: 'Petstore API' }),
    docs({ out: './examples/petstore/generated/docs', title: 'Petstore API' }),
  ],
});
