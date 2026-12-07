import { describe, it, expect } from 'vitest';
import { IrBuilder } from '../src/ir/builder.js';
import type { ApiSpec } from '../src/ir/types.js';
import { diffSpecs } from '../src/diff/spec-diff.js';
import type { ChangeRule, DiffReport } from '../src/diff/types.js';

type Obj = Record<string, unknown>;

/** Builds a normalized spec from a small raw OpenAPI document. */
function spec(paths: Obj, schemas: Obj = {}, info: Obj = {}): ApiSpec {
  const raw = {
    openapi: '3.0.3',
    info: { title: 'Pets', version: '1.0.0', ...info },
    paths,
    components: { schemas },
  };
  return new IrBuilder().build(raw as unknown as Parameters<IrBuilder['build']>[0]);
}

const json = (schema: Obj) => ({ content: { 'application/json': { schema } } });

const getPet = (extra: Obj = {}, responseSchema: Obj = { $ref: '#/components/schemas/Pet' }): Obj => ({
  get: {
    operationId: 'getPet',
    tags: ['pets'],
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
    responses: { '200': { description: 'ok', ...json(responseSchema) } },
    ...extra,
  },
});

const PET_SCHEMA: Obj = {
  Pet: {
    type: 'object',
    required: ['id', 'name'],
    properties: {
      id: { type: 'integer' },
      name: { type: 'string' },
      tag: { type: 'string' },
    },
  },
};

/** Runs the diff and returns the report. */
function run(oldSpec: ApiSpec, newSpec: ApiSpec): DiffReport {
  return diffSpecs(oldSpec, newSpec);
}

/** Returns the first change with the given rule, failing the test if missing. */
function expectRule(report: DiffReport, rule: ChangeRule) {
  const change = report.changes.find((c) => c.rule === rule);
  expect(change, `expected rule ${rule} in ${JSON.stringify(report.changes)}`).toBeDefined();
  return change!;
}

const base = () => spec({ '/pets/{id}': getPet() }, PET_SCHEMA);

describe('diffSpecs: breaking-change classification', () => {
  it('reports identical specs as having no changes', () => {
    const report = run(base(), base());
    expect(report.changes).toEqual([]);
    expect(report.suggestedBump).toBe('none');
  });

  it('flags a removed path as breaking', () => {
    const newSpec = spec({}, PET_SCHEMA);
    const change = expectRule(run(base(), newSpec), 'path-removed');
    expect(change.severity).toBe('breaking');
    expect(change.location).toBe('/pets/{id}');
  });

  it('flags a removed operation on a path that still exists as breaking', () => {
    const oldSpec = spec({ '/pets/{id}': { ...getPet(), delete: { operationId: 'deletePet', responses: {} } } }, PET_SCHEMA);
    const newSpec = base();
    const change = expectRule(run(oldSpec, newSpec), 'operation-removed');
    expect(change.severity).toBe('breaking');
    expect(change.location).toBe('DELETE /pets/{id}');
  });

  it('treats an added path as non-breaking and suggests a minor bump', () => {
    const newSpec = spec({ ...{ '/pets/{id}': getPet() }, '/owners': { get: { operationId: 'listOwners', responses: {} } } }, PET_SCHEMA);
    const report = run(base(), newSpec);
    expect(expectRule(report, 'operation-added').severity).toBe('non-breaking');
    expect(report.suggestedBump).toBe('minor');
  });

  it('flags a new required query parameter as breaking', () => {
    const newSpec = spec(
      {
        '/pets/{id}': getPet({
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
            { name: 'expand', in: 'query', required: true, schema: { type: 'boolean' } },
          ],
        }),
      },
      PET_SCHEMA
    );
    const change = expectRule(run(base(), newSpec), 'parameter-required');
    expect(change.severity).toBe('breaking');
    expect(change.location).toContain('query:expand');
  });

  it('treats a new optional parameter as non-breaking', () => {
    const newSpec = spec(
      {
        '/pets/{id}': getPet({
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
            { name: 'expand', in: 'query', required: false, schema: { type: 'boolean' } },
          ],
        }),
      },
      PET_SCHEMA
    );
    expect(expectRule(run(base(), newSpec), 'parameter-added').severity).toBe('non-breaking');
  });

  it('flags an optional parameter that becomes required as breaking', () => {
    const oldSpec = spec(
      {
        '/pets/{id}': getPet({
          parameters: [{ name: 'limit', in: 'query', required: false, schema: { type: 'integer' } }],
        }),
      },
      PET_SCHEMA
    );
    const newSpec = spec(
      {
        '/pets/{id}': getPet({
          parameters: [{ name: 'limit', in: 'query', required: true, schema: { type: 'integer' } }],
        }),
      },
      PET_SCHEMA
    );
    expect(expectRule(run(oldSpec, newSpec), 'parameter-required').severity).toBe('breaking');
  });

  it('flags a removed required response field as breaking', () => {
    const newSchemas = { Pet: { type: 'object', required: ['id'], properties: { id: { type: 'integer' }, tag: { type: 'string' } } } };
    const change = expectRule(run(base(), spec({ '/pets/{id}': getPet() }, newSchemas)), 'response-field-removed');
    expect(change.severity).toBe('breaking');
    expect(change.location).toBe('GET /pets/{id} > response 200.name');
  });

  it('treats a removed optional response field as non-breaking', () => {
    const newSchemas = { Pet: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'integer' }, name: { type: 'string' } } } };
    const change = expectRule(run(base(), spec({ '/pets/{id}': getPet() }, newSchemas)), 'response-optional-field-removed');
    expect(change.severity).toBe('non-breaking');
  });

  it('flags an existing optional request field that becomes required as breaking', () => {
    const body = (schema: Obj, required = true) => ({
      post: {
        operationId: 'createPet',
        requestBody: { required, ...json(schema) },
        responses: { '201': { description: 'created' } },
      },
    });
    const oldSpec = spec({ '/pets': body({ type: 'object', properties: { name: { type: 'string' } } }) }, {});
    const newSpec = spec({ '/pets': body({ type: 'object', required: ['name'], properties: { name: { type: 'string' } } }) }, {});
    const change = expectRule(run(oldSpec, newSpec), 'request-field-required');
    expect(change.severity).toBe('breaking');
  });

  it('flags a changed primitive type as breaking', () => {
    const newSchemas = {
      Pet: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string' }, name: { type: 'string' }, tag: { type: 'string' } } },
    };
    const change = expectRule(run(base(), spec({ '/pets/{id}': getPet() }, newSchemas)), 'type-changed');
    expect(change.severity).toBe('breaking');
    expect(change.message).toContain('integer to string');
  });

  it('classifies response enum values by direction: added is breaking, removed is not', () => {
    const enumSpec = (values: string[]) =>
      spec({ '/pets/{id}': getPet({}, { $ref: '#/components/schemas/Status' }) }, { Status: { type: 'string', enum: values } });
    const removed = expectRule(run(enumSpec(['available', 'sold']), enumSpec(['available'])), 'response-enum-value-removed');
    expect(removed.severity).toBe('non-breaking');
    expect(removed.message).toContain("'sold'");

    const added = expectRule(run(enumSpec(['available']), enumSpec(['available', 'sold'])), 'response-enum-value-added');
    expect(added.severity).toBe('breaking');
  });

  it('flags a new required request body as breaking', () => {
    const withBody = spec(
      { '/pets': { post: { operationId: 'createPet', requestBody: { required: true, ...json({ type: 'object' }) }, responses: {} } } },
      {}
    );
    const without = spec({ '/pets': { post: { operationId: 'createPet', responses: {} } } }, {});
    expect(expectRule(run(without, withBody), 'request-body-required').severity).toBe('breaking');
  });

  it('flags a removed response status as breaking', () => {
    const oldSpec = spec(
      { '/pets/{id}': { get: { operationId: 'getPet', responses: { '200': { description: 'ok' }, '404': { description: 'missing' } } } } },
      {}
    );
    const newSpec = spec({ '/pets/{id}': { get: { operationId: 'getPet', responses: { '200': { description: 'ok' } } } } }, {});
    expect(expectRule(run(oldSpec, newSpec), 'response-status-removed').severity).toBe('breaking');
  });

  it('flags a newly required security requirement as breaking', () => {
    const oldSpec = spec({ '/pets/{id}': getPet() }, PET_SCHEMA);
    const newOp = getPet();
    (newOp.get as Obj).security = [{ bearer: [] }];
    const newSpec = spec({ '/pets/{id}': newOp }, PET_SCHEMA);
    expect(expectRule(run(oldSpec, newSpec), 'security-scheme-added').severity).toBe('breaking');
  });

  it('classifies summary and version changes as documentation-only and suggests a patch bump', () => {
    const oldSpec = spec({ '/pets/{id}': getPet({ summary: 'Get a pet' }) }, PET_SCHEMA);
    const newSpec = spec({ '/pets/{id}': getPet({ summary: 'Fetch a pet' }) }, PET_SCHEMA, { version: '1.0.1' });
    const report = run(oldSpec, newSpec);
    expect(expectRule(report, 'summary-changed').severity).toBe('documentation');
    expect(expectRule(report, 'info-changed').severity).toBe('documentation');
    expect(report.counts.breaking).toBe(0);
    expect(report.suggestedBump).toBe('patch');
  });

  it('suggests a major bump whenever a breaking change exists', () => {
    const report = run(base(), spec({}, PET_SCHEMA));
    expect(report.counts.breaking).toBeGreaterThan(0);
    expect(report.suggestedBump).toBe('major');
  });

  it('terminates on recursive schemas and still finds changes inside them', () => {
    const tree = (extra: Obj) => ({
      Node: {
        type: 'object',
        required: ['value'],
        properties: { value: { type: 'string' }, next: { $ref: '#/components/schemas/Node' }, ...extra },
      },
    });
    const oldSpec = spec({ '/nodes': { get: { operationId: 'getNode', responses: { '200': { description: 'ok', ...json({ $ref: '#/components/schemas/Node' }) } } } } }, tree({}));
    const newSpec = spec({ '/nodes': { get: { operationId: 'getNode', responses: { '200': { description: 'ok', ...json({ $ref: '#/components/schemas/Node' }) } } } } }, {
      Node: { type: 'object', required: ['value'], properties: { value: { type: 'integer' }, next: { $ref: '#/components/schemas/Node' } } },
    });
    const change = expectRule(run(oldSpec, newSpec), 'type-changed');
    expect(change.location).toContain('.value');
  });
});

describe('diffSpecs report shape', () => {
  it('sorts breaking changes first and counts each severity', () => {
    const report = run(base(), spec({ '/owners': { get: { operationId: 'listOwners', responses: {} } } }, PET_SCHEMA));
    expect(report.changes[0].severity).toBe('breaking');
    expect(report.counts.breaking + report.counts['non-breaking'] + report.counts.documentation).toBe(report.changes.length);
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });
});
