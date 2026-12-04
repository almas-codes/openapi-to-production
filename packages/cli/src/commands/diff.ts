import pc from 'picocolors';
import { loadSpec, diffSpecs, type DiffReport, type SpecChange } from '@o2p/core';

export interface DiffOptions {
  /** `breaking` exits 1 when breaking changes exist; `none` always exits 0 (report only). */
  failOn?: 'breaking' | 'none';
  /** Print the report as JSON on stdout instead of the human-readable format. */
  json?: boolean;
}

const SECTIONS: { severity: SpecChange['severity']; title: string; color: (s: string) => string }[] = [
  { severity: 'breaking', title: '🚨 Breaking changes', color: pc.red },
  { severity: 'non-breaking', title: '✨ Non-breaking changes', color: pc.green },
  { severity: 'documentation', title: '📝 Documentation-only changes', color: pc.blue },
];

/** Renders a report for terminals. */
export function formatReport(report: DiffReport, oldPath: string, newPath: string): string {
  const lines: string[] = [
    pc.cyan(`⚡ Comparing OpenAPI specs`),
    `  Old: ${oldPath} (${report.old.title} ${report.old.version})`,
    `  New: ${newPath} (${report.new.title} ${report.new.version})`,
    '',
  ];

  if (report.changes.length === 0) {
    lines.push(pc.blue('✔ No changes detected between specifications.'));
  }

  for (const section of SECTIONS) {
    const items = report.changes.filter((c) => c.severity === section.severity);
    if (items.length === 0) continue;
    lines.push(section.color(`${section.title} (${items.length}):`));
    for (const c of items) {
      lines.push(section.color(`  - [${c.rule}] ${c.location}: ${c.message}`));
    }
    lines.push('');
  }

  lines.push(`Suggested version bump: ${pc.bold(report.suggestedBump.toUpperCase())}`);
  return lines.join('\n');
}

/**
 * `o2p diff <old> <new>`: classifies changes between two specs and sets the exit code.
 * Exit codes: 0 ok, 1 breaking changes with `--fail-on=breaking`, 3 spec could not be loaded.
 */
export async function diffCommand(oldPath: string, newPath: string, options: DiffOptions = {}) {
  const failOn = options.failOn ?? 'breaking';
  try {
    const oldSpec = await loadSpec(oldPath);
    const newSpec = await loadSpec(newPath);
    const report = diffSpecs(oldSpec, newSpec);

    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatReport(report, oldPath, newPath));
    }

    if (failOn === 'breaking' && report.counts.breaking > 0) {
      process.exitCode = 1;
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(pc.red(`✖ Diff failed: ${message}`));
    process.exit(3);
  }
}
