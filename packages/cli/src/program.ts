import { Command, CommanderError, Option, type OutputConfiguration } from 'commander';
import { initCommand } from './commands/init.js';
import { generateCommand } from './commands/generate.js';
import { checkCommand } from './commands/check.js';
import { mockCommand } from './commands/mock.js';
import { lintCommand } from './commands/lint.js';
import { diffCommand } from './commands/diff.js';

/** Exit code for command-line usage errors (unknown option, missing argument, bad choice). */
export const USAGE_ERROR_EXIT_CODE = 3;

/**
 * Builds the `o2p` command tree. Commander errors are thrown as `CommanderError` instead of
 * exiting, so the caller can map them with {@link exitCodeFor}.
 * @param output optional output overrides (tests use them to silence help text)
 */
export function createProgram(output?: OutputConfiguration): Command {
  const program = new Command();
  // Set before adding subcommands: they copy these settings when created.
  program.exitOverride();
  if (output) program.configureOutput(output);

  program
    .name('o2p')
    .description('openapi-to-production: Turn one openapi.yaml into a production-grade regenerable full-stack')
    .version('0.1.0');

  program.command('init').description('Interactive setup to create o2p.config.ts').action(initCommand);

  program
    .command('generate')
    .description('Run configured generators from OpenAPI specification')
    .option('-c, --config <path>', 'Path to o2p.config.ts')
    .option('-f, --force', 'Force overwrite user-modified files without conflict prompts')
    .option('--dry-run', 'Simulate generation without writing to disk')
    .option('-w, --watch', 'Watch spec file and regenerate on changes')
    .action(generateCommand);

  program
    .command('check')
    .description('Check for spec ↔ code drift (exit 1 if code has drifted)')
    .option('-c, --config <path>', 'Path to o2p.config.ts')
    .action(checkCommand);

  program
    .command('mock')
    .description('Start a fake-data mock server from an OpenAPI spec (no request validation)')
    .option('-s, --spec <path>', 'Path to openapi.yaml', './openapi.yaml')
    .option('-p, --port <port>', 'Port number to listen on', (v) => parseInt(v, 10), 4010)
    .option('-d, --delay <ms>', 'Simulated response delay in milliseconds', (v) => parseInt(v, 10), 0)
    .action(mockCommand);

  program
    .command('lint')
    .description('Lint OpenAPI specification quality rules')
    .argument('[spec]', 'Path to OpenAPI spec', './openapi.yaml')
    .action(lintCommand);

  program
    .command('diff')
    .description('Classify changes between two specs as breaking, non-breaking or documentation-only')
    .argument('<oldSpec>', 'Path to base OpenAPI spec')
    .argument('<newSpec>', 'Path to modified OpenAPI spec')
    .addOption(
      new Option('--fail-on <level>', 'Exit 1 when breaking changes exist (none = report only)')
        .choices(['breaking', 'none'])
        .default('breaking')
    )
    .option('--json', 'Print the report as JSON')
    .action((oldSpec: string, newSpec: string, opts: { failOn: 'breaking' | 'none'; json?: boolean }) =>
      diffCommand(oldSpec, newSpec, { failOn: opts.failOn, json: opts.json })
    );

  return program;
}

/**
 * Maps a commander error to a process exit code: 0 for `--help` and `--version`,
 * {@link USAGE_ERROR_EXIT_CODE} for usage errors. Exit 1 stays reserved for
 * "breaking changes found" (`diff`) and "drift found" (`check`).
 */
export function exitCodeFor(err: CommanderError): number {
  return err.exitCode === 0 ? 0 : USAGE_ERROR_EXIT_CODE;
}

/**
 * Parses `argv` (as in `process.argv`) and exits with the mapped code on a commander error.
 * @param argv full argument vector including the node binary and script path
 */
export function runCli(argv: string[]): void {
  const program = createProgram();
  try {
    program.parse(argv);
  } catch (err: unknown) {
    if (err instanceof CommanderError) process.exit(exitCodeFor(err));
    throw err;
  }
}
