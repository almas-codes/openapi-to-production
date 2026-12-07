import type { ApiSpec, Operation, Parameter } from '../ir/types.js';
import { diffSchema, type SchemaDiffContext } from './schema-diff.js';
import { makeChange, sortChanges, suggestBump } from './rules.js';
import { diffSecurity } from './security-diff.js';
import type { DiffReport, SpecChange } from './types.js';

const opKey = (op: Operation) => `${op.method.toUpperCase()} ${op.path}`;

/**
 * Compares two normalized specs, classifies every change as breaking, non-breaking,
 * or documentation-only, and suggests a semver bump. Severity per rule: `RULE_SEVERITY`.
 * @param oldSpec the base specification
 * @param newSpec the candidate specification
 */
export function diffSpecs(oldSpec: ApiSpec, newSpec: ApiSpec): DiffReport {
  const changes: SpecChange[] = [];
  const ctx: SchemaDiffContext = {
    oldSchemas: oldSpec.schemas,
    newSchemas: newSpec.schemas,
    changes,
    visiting: new Set(),
  };

  if (oldSpec.info.title !== newSpec.info.title || oldSpec.info.description !== newSpec.info.description) {
    changes.push(makeChange('info-changed', 'info', 'API title or description changed'));
  }
  if (oldSpec.info.version !== newSpec.info.version) {
    changes.push(
      makeChange('info-changed', 'info', `version changed from ${oldSpec.info.version} to ${newSpec.info.version}`)
    );
  }

  const oldOps = new Map(oldSpec.operations.map((o) => [opKey(o), o]));
  const newOps = new Map(newSpec.operations.map((o) => [opKey(o), o]));
  const oldPaths = new Set(oldSpec.operations.map((o) => o.path));
  const newPaths = new Set(newSpec.operations.map((o) => o.path));

  for (const path of oldPaths) {
    if (!newPaths.has(path)) changes.push(makeChange('path-removed', path, `path ${path} removed`));
  }
  for (const [key, oldOp] of oldOps) {
    // Operations under a removed path are reported once, as path-removed.
    if (!newOps.has(key) && newPaths.has(oldOp.path)) {
      changes.push(makeChange('operation-removed', key, `operation ${key} removed`));
    }
  }
  for (const [key, newOp] of newOps) {
    const oldOp = oldOps.get(key);
    if (oldOp) {
      diffOperation(ctx, oldOp, newOp, key);
    } else {
      changes.push(makeChange('operation-added', key, `operation ${key} added`));
    }
  }

  const sorted = sortChanges(changes);
  const counts = { breaking: 0, 'non-breaking': 0, documentation: 0 };
  for (const c of sorted) counts[c.severity]++;

  return {
    old: { title: oldSpec.info.title, version: oldSpec.info.version },
    new: { title: newSpec.info.title, version: newSpec.info.version },
    changes: sorted,
    counts,
    suggestedBump: suggestBump(sorted),
  };
}

function diffOperation(ctx: SchemaDiffContext, oldOp: Operation, newOp: Operation, key: string): void {
  const { changes } = ctx;

  if (!oldOp.deprecated && newOp.deprecated) {
    changes.push(makeChange('operation-deprecated', key, `operation ${key} deprecated`));
  }
  if (oldOp.summary !== newOp.summary) {
    changes.push(makeChange('summary-changed', key, 'operation summary changed'));
  }

  diffSecurity(ctx, oldOp.securityRequirements, newOp.securityRequirements, key);
  diffParameters(ctx, oldOp.parameters, newOp.parameters, key);
  diffRequestBody(ctx, oldOp, newOp, key);
  diffResponses(ctx, oldOp, newOp, key);
}

function diffParameters(ctx: SchemaDiffContext, oldParams: Parameter[], newParams: Parameter[], key: string): void {
  const paramKey = (p: Parameter) => `${p.in}:${p.name}`;
  const oldMap = new Map(oldParams.map((p) => [paramKey(p), p]));
  const newMap = new Map(newParams.map((p) => [paramKey(p), p]));

  for (const [k, oldP] of oldMap) {
    const loc = `${key} > parameter ${k}`;
    const newP = newMap.get(k);
    if (!newP) {
      ctx.changes.push(makeChange('parameter-removed', loc, `parameter '${oldP.name}' (${oldP.in}) removed`));
      continue;
    }
    if (!oldP.required && newP.required) {
      ctx.changes.push(makeChange('parameter-required', loc, `parameter '${oldP.name}' (${oldP.in}) is now required`));
    }
    diffSchema(ctx, oldP.schema, newP.schema, loc, 'request');
  }
  for (const [k, newP] of newMap) {
    if (oldMap.has(k)) continue;
    const loc = `${key} > parameter ${k}`;
    if (newP.required) {
      ctx.changes.push(makeChange('parameter-required', loc, `new required parameter '${newP.name}' (${newP.in})`));
    } else {
      ctx.changes.push(makeChange('parameter-added', loc, `optional parameter '${newP.name}' (${newP.in}) added`));
    }
  }
}

function diffRequestBody(ctx: SchemaDiffContext, oldOp: Operation, newOp: Operation, key: string): void {
  const loc = `${key} > request body`;
  const o = oldOp.requestBody;
  const n = newOp.requestBody;
  if (!o && n) {
    ctx.changes.push(
      n.required
        ? makeChange('request-body-required', loc, 'new required request body')
        : makeChange('request-body-added', loc, 'optional request body added')
    );
  } else if (o && !n) {
    ctx.changes.push(makeChange('request-body-removed', loc, 'request body removed'));
  } else if (o && n) {
    if (!o.required && n.required) {
      ctx.changes.push(makeChange('request-body-required', loc, 'request body is now required'));
    }
    if (o.contentType !== n.contentType) {
      ctx.changes.push(
        makeChange('request-content-type-changed', loc, `content type changed from ${o.contentType} to ${n.contentType}`)
      );
    }
    diffSchema(ctx, o.schema, n.schema, loc, 'request');
  }
}

function diffResponses(ctx: SchemaDiffContext, oldOp: Operation, newOp: Operation, key: string): void {
  const oldMap = new Map(oldOp.responses.map((r) => [r.status, r]));
  const newMap = new Map(newOp.responses.map((r) => [r.status, r]));

  for (const [status, oldR] of oldMap) {
    const loc = `${key} > response ${status}`;
    const newR = newMap.get(status);
    if (!newR) {
      ctx.changes.push(makeChange('response-status-removed', loc, `response ${status} removed`));
      continue;
    }
    // A body is present when the response declares content (with or without a schema).
    const oldBody = oldR.contentType !== undefined;
    const newBody = newR.contentType !== undefined;
    if (oldBody && !newBody) {
      ctx.changes.push(makeChange('response-body-removed', loc, `response ${status} no longer has a body`));
    } else if (!oldBody && newBody) {
      ctx.changes.push(makeChange('response-body-added', loc, `response ${status} now has a body`));
    } else if (oldBody && newBody && oldR.contentType !== newR.contentType) {
      ctx.changes.push(
        makeChange(
          'response-content-type-changed',
          loc,
          `content type changed from ${oldR.contentType} to ${newR.contentType}`
        )
      );
    }
    if (oldR.schema && newR.schema) {
      diffSchema(ctx, oldR.schema, newR.schema, loc, 'response');
    }
  }
  for (const status of newMap.keys()) {
    if (!oldMap.has(status)) {
      ctx.changes.push(makeChange('response-status-added', `${key} > response ${status}`, `response ${status} added`));
    }
  }
}
