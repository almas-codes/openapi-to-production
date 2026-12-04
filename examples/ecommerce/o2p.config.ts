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
  input: './examples/ecommerce/openapi.yaml',
  generators: [
    dotnet({ out: './examples/ecommerce/generated/backend', namespace: 'Commerce.Api' }),
    tsClient({ out: './examples/ecommerce/generated/frontend/api', zod: true }),
    react({ out: './examples/ecommerce/generated/frontend/api/hooks', queryLib: 'tanstack-v5' }),
    nextjs({ out: './examples/ecommerce/generated/frontend/api/next', actions: true }),
    tests({
      out: './examples/ecommerce/generated/tests',
      target: 'both',
      namespace: 'Commerce.Api.Tests',
      clientImport: '../frontend/api/client.js',
    }),
    postman({ out: './examples/ecommerce/generated/postman', name: 'Commerce API' }),
    docs({ out: './examples/ecommerce/generated/docs', title: 'Commerce API' }),
  ],
});
