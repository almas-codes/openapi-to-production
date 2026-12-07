import { describe, it, expect } from 'vitest';
import { CommanderError } from 'commander';
import { createProgram, exitCodeFor, USAGE_ERROR_EXIT_CODE } from '../src/program.js';

/** Parses `args` without running any action and returns the exit code the CLI would use. */
function exitCodeOf(args: string[]): number {
  const silent = { writeOut: () => {}, writeErr: () => {} };
  try {
    createProgram(silent).parse(args, { from: 'user' });
  } catch (err: unknown) {
    if (err instanceof CommanderError) return exitCodeFor(err);
    throw err;
  }
  throw new Error(`expected commander to stop on: ${args.join(' ')}`);
}

describe('o2p exit codes for commander errors', () => {
  it('exits 0 for --help and --version', () => {
    expect(exitCodeOf(['--help'])).toBe(0);
    expect(exitCodeOf(['diff', '--help'])).toBe(0);
    expect(exitCodeOf(['--version'])).toBe(0);
  });

  it('exits 3 (not 1, which means breaking changes) for usage errors', () => {
    expect(USAGE_ERROR_EXIT_CODE).toBe(3);
    expect(exitCodeOf(['diff', 'only-one.yaml'])).toBe(3);
    expect(exitCodeOf(['diff', 'a.yaml', 'b.yaml', '--fail-on', 'sometimes'])).toBe(3);
    expect(exitCodeOf(['diff', 'a.yaml', 'b.yaml', '--bogus'])).toBe(3);
    expect(exitCodeOf(['no-such-command'])).toBe(3);
  });
});
