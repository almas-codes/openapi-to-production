import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { loadSpec } from '../src/loader/index.js';
import { diffSpecs } from '../src/diff/spec-diff.js';
import type { ChangeRule, DiffReport, SpecChange } from '../src/diff/types.js';

/** Diffs `tests/fixtures/diff/<name>/old.yaml` against `new.yaml`. */
async function diffFixture(name: string): Promise<DiffReport> {
  const file = (v: string) => fileURLToPath(new URL(`./fixtures/diff/${name}/${v}.yaml`, import.meta.url));
  return diffSpecs(await loadSpec(file('old')), await loadSpec(file('new')));
}

const byRule = (report: DiffReport, rule: ChangeRule): SpecChange[] => report.changes.filter((c) => c.rule === rule);

/** Exactly one change with this rule; returns it. */
function only(report: DiffReport, rule: ChangeRule): SpecChange {
  const found = byRule(report, rule);
  expect(found, `${rule} in ${JSON.stringify(report.changes, null, 2)}`).toHaveLength(1);
  return found[0];
}

describe('diff fixtures', () => {
  it('enum-union-direction: picks enum and union severity by direction', async () => {
    const r = await diffFixture('enum-union-direction');
    expect(only(r, 'request-enum-value-removed')).toMatchObject({ severity: 'breaking', message: "enum value 'sold' removed" });
    expect(only(r, 'request-enum-value-added')).toMatchObject({ severity: 'non-breaking', message: "enum value 'pending' added" });
    expect(only(r, 'response-enum-value-removed')).toMatchObject({ severity: 'non-breaking', message: "enum value 'dog' removed" });
    expect(only(r, 'response-enum-value-added')).toMatchObject({ severity: 'breaking', message: "enum value 'bird' added" });

    expect(only(r, 'request-union-variant-removed')).toMatchObject({ severity: 'breaking', message: "variant 'Dog' removed" });
    expect(only(r, 'request-union-variant-added').severity).toBe('non-breaking');
    expect(only(r, 'response-union-variant-removed').severity).toBe('non-breaking');
    expect(only(r, 'response-union-variant-added')).toMatchObject({ severity: 'breaking', message: "variant 'Bird' added" });
  });

  it('union-matching: pairs variants by discriminator and type, and diffs inside them', async () => {
    const r = await diffFixture('union-matching');
    const changed = byRule(r, 'type-changed');
    expect(changed.map((c) => c.location).sort()).toEqual([
      'GET /shapes > response 200.samples<#2 array>[]',
      expect.stringMatching(/^GET \/shapes > response 200\.shape<.+>\.radius$/),
    ]);
    expect(changed.find((c) => c.location.endsWith('.radius'))?.message).toBe('type changed from number to string');
    // Reordering the variants is not an add or a remove.
    expect(r.changes.filter((c) => c.rule.includes('union-variant'))).toEqual([]);
  });

  it('shared-schema: reports a changed schema at every operation that uses it', async () => {
    const r = await diffFixture('shared-schema');
    expect(byRule(r, 'type-changed').map((c) => c.location)).toEqual([
      'GET /pets > response 200[].name',
      'GET /pets/{id} > response 200.name',
    ]);
  });

  it('schema-gaps: nullable, constraints, optional response fields, bodies and content types', async () => {
    const r = await diffFixture('schema-gaps');
    const tightened = byRule(r, 'request-constraint-tightened');
    expect(tightened.map((c) => `${c.location}: ${c.message}`)).toEqual([
      'POST /pets > request body.age: constraint tightened: minimum 0 -> 1',
      'POST /pets > request body.code: constraint tightened: pattern added',
      'POST /pets > request body.name: constraint tightened: maxLength 50 -> 20',
    ]);
    expect(tightened.every((c) => c.severity === 'breaking')).toBe(true);
    expect(only(r, 'request-nullable-removed')).toMatchObject({ severity: 'breaking', location: 'POST /pets > request body.nickname' });
    expect(byRule(r, 'response-nullable-added').every((c) => c.severity === 'breaking')).toBe(true);
    expect(byRule(r, 'response-nullable-added').map((c) => c.location)).toContain('POST /pets > response 201.tag');
    expect(byRule(r, 'response-field-optional').map((c) => c.location)).toContain('POST /pets > response 201.name');
    expect(only(r, 'response-field-optional').severity).toBe('breaking');
    expect(only(r, 'response-body-removed')).toMatchObject({ severity: 'breaking', location: 'GET /pets > response 200' });
    expect(only(r, 'response-body-added')).toMatchObject({ severity: 'non-breaking', location: 'POST /pets > response 202' });
    expect(only(r, 'response-content-type-changed')).toMatchObject({
      severity: 'breaking',
      message: 'content type changed from text/csv to application/json',
    });
    expect(only(r, 'request-content-type-changed').severity).toBe('breaking');
  });

  it('security: honours the spec-wide default and compares alternatives (OR of ANDs)', async () => {
    const r = await diffFixture('security');
    const at = (path: string) => r.changes.filter((c) => c.location === `GET ${path}`);
    expect(at('/inherits')).toEqual([
      expect.objectContaining({ rule: 'security-alternative-removed', severity: 'breaking', message: "security option 'apiKey' removed" }),
    ]);
    expect(at('/gains-option')).toEqual([
      expect.objectContaining({ rule: 'security-alternative-added', severity: 'non-breaking' }),
    ]);
    expect(at('/gains-scheme')).toEqual([
      expect.objectContaining({ rule: 'security-scheme-added', severity: 'breaking', message: "'apiKey' now also required (was bearer)" }),
    ]);
    expect(at('/public')).toEqual([]);
    // AND -> OR loosens access: reported, but nothing breaking.
    expect(at('/loosened').length).toBeGreaterThan(0);
    expect(at('/loosened').every((c) => c.severity === 'non-breaking')).toBe(true);
  });

  it('refs: resolves $ref parameters, request bodies, responses, path-level parameters and allOf', async () => {
    const r = await diffFixture('refs');
    const required = byRule(r, 'parameter-required').map((c) => c.location);
    expect(required).toEqual(['PUT /dogs/{id} > parameter header:X-Trace', 'PUT /dogs/{id} > parameter query:limit']);
    expect(only(r, 'request-body-required').location).toBe('PUT /dogs/{id} > request body');
    expect(byRule(r, 'type-changed').map((c) => c.location)).toEqual([
      'PUT /dogs/{id} > request body.name',
      'PUT /dogs/{id} > response 200.name',
    ]);
    expect(only(r, 'response-field-optional').location).toBe('PUT /dogs/{id} > response 200.legs');
  });
});
