import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import pc from 'picocolors';
import { loadSpec, matchesGenerated, runPipeline, type Logger } from '@o2p/core';

export async function checkCommand(options: { config?: string }) {
  const configPath = path.resolve(process.cwd(), options.config || 'o2p.config.ts');
  console.log(pc.cyan(`\n🔍 Checking for OpenAPI spec <-> code drift...`));

  try {
    const configUrl = pathToFileURL(configPath).href;
    const mod = await import(configUrl);
    const userConfig = mod.default || mod;

    const spec = await loadSpec(userConfig.input);

    const logger: Logger = {
      info: () => {},
      warn: () => {},
      error: () => {},
      debug: () => {},
      child: () => logger,
    };

    const result = await runPipeline(
      {
        input: userConfig.input,
        generators: userConfig.generators,
        dryRun: true,
        logger,
      },
      spec
    );

    let hasDrift = false;
    const fs = await import('node:fs/promises');

    for (const f of result.files) {
      // Scaffold files belong to the user after the first run, so they cannot drift.
      if (f.kind === 'scaffold') continue;
      try {
        const current = await fs.readFile(f.absPath, 'utf8');
        // Compare the file text (header + body), ignoring CRLF vs LF: any edit to a generated file is drift.
        if (!matchesGenerated(f.absPath, f.content, current)) {
          console.log(pc.red(`✖ Drift detected in: ${f.absPath}`));
          hasDrift = true;
        }
      } catch {
        console.log(pc.red(`✖ Missing generated file: ${f.absPath}`));
        hasDrift = true;
      }
    }

    if (hasDrift) {
      console.error(pc.red('\n✖ Check failed: Generated code has drifted from OpenAPI spec. Run "o2p generate" to sync.'));
      process.exit(1);
    } else {
      console.log(pc.green('\n✔ All generated code is in sync with OpenAPI specification.'));
      process.exit(0);
    }
  } catch (err: any) {
    console.error(pc.red(`✖ Check failed: ${err.message}`));
    process.exit(1);
  }
}
