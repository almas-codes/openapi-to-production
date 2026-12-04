import { z } from 'zod';
import {
  defineGenerator,
  type GeneratorContext,
  type GeneratedFile,
} from '@o2p/core';

export const DocsOptionsSchema = z.object({
  out: z.string(),
  title: z.string().optional(),
});

export type DocsOptions = z.infer<typeof DocsOptionsSchema>;

/** Escapes text for HTML element content and attribute values. */
const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Escapes a value for a Markdown table cell. */
const escapeCell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

export default function docs(options: Partial<DocsOptions> & { out: string }) {
  return {
    generator: defineGenerator({
      name: 'docs',
      optionsSchema: DocsOptionsSchema,
      async generate(ctx: GeneratorContext<DocsOptions>): Promise<GeneratedFile[]> {
        const { spec, options: opts } = ctx;
        const title = opts.title || spec.info.title;
        const files: GeneratedFile[] = [];

        // 1. Markdown documentation
        let mdContent = `# ${title}\n\n`;
        mdContent += `> Version: ${spec.info.version}\n\n`;
        if (spec.info.description) {
          mdContent += `${spec.info.description}\n\n`;
        }

        mdContent += `## Endpoints Summary\n\n`;
        mdContent += `| Method | Path | Summary | Tag |\n`;
        mdContent += `| --- | --- | --- | --- |\n`;
        for (const op of spec.operations) {
          mdContent += `| \`${op.method.toUpperCase()}\` | \`${escapeCell(op.path)}\` | ${escapeCell(op.summary || '-')} | ${escapeCell(op.tag)} |\n`;
        }
        mdContent += `\n`;

        files.push({ path: 'API.md', content: mdContent, kind: 'generated' });

        // 2. Self-contained HTML page: no CDN script and no external spec file needed.
        const rows = spec.operations
          .map(
            (op) =>
              `      <tr><td><code>${op.method.toUpperCase()}</code></td><td><code>${escapeHtml(op.path)}</code></td>` +
              `<td>${escapeHtml(op.summary || '-')}</td><td>${escapeHtml(op.tag)}</td></tr>`
          )
          .join('\n');
        const htmlContent = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(title)} - API Reference</title>
    <style>
      body { font-family: system-ui, sans-serif; margin: 2rem; color: #1a1a1a; }
      table { border-collapse: collapse; width: 100%; }
      th, td { border-bottom: 1px solid #ddd; padding: 0.5rem; text-align: left; }
    </style>
  </head>
  <body>
    <h1>${escapeHtml(title)}</h1>
    <p>Version ${escapeHtml(spec.info.version)}</p>
    <h2>Endpoints</h2>
    <table>
      <thead>
        <tr><th scope="col">Method</th><th scope="col">Path</th><th scope="col">Summary</th><th scope="col">Tag</th></tr>
      </thead>
      <tbody>
${rows}
      </tbody>
    </table>
  </body>
</html>
`;

        files.push({ path: 'index.html', content: htmlContent, kind: 'generated' });

        return files;
      },
    }),
    options,
    outDir: options.out,
  };
}
