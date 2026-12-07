import type { Constraints, NamedSchema, Schema } from '../ir/types.js';
import { makeChange } from './rules.js';
import type { SpecChange } from './types.js';
import { matchVariants, variantLabel } from './union-match.js';
import { describe, resolveSchema } from './schema-util.js';

/** `request`: the server reads this value. `response`: the client reads this value. */
export type Direction = 'request' | 'response';

export interface SchemaDiffContext {
  oldSchemas: Record<string, NamedSchema>;
  newSchemas: Record<string, NamedSchema>;
  changes: SpecChange[];
  /**
   * Ref pairs being compared on the current path (ancestors only), so recursive models
   * terminate while a schema shared by several operations is still reported at each location.
   */
  visiting: Set<string>;
}

type ObjectSchema = Extract<Schema, { kind: 'object' }>;
type UnionSchema = Extract<Schema, { kind: 'union' }>;
type Bounds = Constraints & { minItems?: number; maxItems?: number };

/** Compares two schemas and records every change found under `location`. */
export function diffSchema(
  ctx: SchemaDiffContext,
  oldSchema: Schema,
  newSchema: Schema,
  location: string,
  direction: Direction
): void {
  let key: string | undefined;
  if (oldSchema.kind === 'ref' && newSchema.kind === 'ref') {
    key = `${oldSchema.name}>${newSchema.name}>${direction}`;
    if (ctx.visiting.has(key)) return;
    ctx.visiting.add(key);
  }
  try {
    compare(ctx, oldSchema, newSchema, location, direction);
  } finally {
    if (key) ctx.visiting.delete(key);
  }
}

function compare(ctx: SchemaDiffContext, oldSchema: Schema, newSchema: Schema, location: string, direction: Direction) {
  const { schema: o, nullable: oldNullable } = resolveSchema(oldSchema, ctx.oldSchemas);
  const { schema: n, nullable: newNullable } = resolveSchema(newSchema, ctx.newSchemas);
  const push = (change: SpecChange) => ctx.changes.push(change);

  if (o.kind !== n.kind || (o.kind === 'primitive' && n.kind === 'primitive' && o.type !== n.type)) {
    push(makeChange('type-changed', location, `type changed from ${describe(o)} to ${describe(n)}`));
    return;
  }

  if (oldNullable !== newNullable) {
    const rule = newNullable ? (`${direction}-nullable-added` as const) : (`${direction}-nullable-removed` as const);
    push(makeChange(rule, location, newNullable ? 'value is now nullable' : 'value is no longer nullable'));
  }

  if (o.kind === 'primitive' && n.kind === 'primitive') {
    if (direction === 'request') diffConstraints(ctx, o.constraints, n.constraints, location);
  } else if (o.kind === 'object' && n.kind === 'object') {
    diffObject(ctx, o, n, location, direction);
  } else if (o.kind === 'array' && n.kind === 'array') {
    if (direction === 'request') diffConstraints(ctx, o.constraints, n.constraints, location);
    diffSchema(ctx, o.items, n.items, `${location}[]`, direction);
  } else if (o.kind === 'enum' && n.kind === 'enum') {
    const oldValues = new Set(o.values.map(String));
    const newValues = new Set(n.values.map(String));
    for (const v of oldValues) {
      if (!newValues.has(v)) push(makeChange(`${direction}-enum-value-removed`, location, `enum value '${v}' removed`));
    }
    for (const v of newValues) {
      if (!oldValues.has(v)) push(makeChange(`${direction}-enum-value-added`, location, `enum value '${v}' added`));
    }
  } else if (o.kind === 'union' && n.kind === 'union') {
    diffUnion(ctx, o, n, location, direction);
  }
}

/** Request only: a value the server accepted before must still be accepted. */
function diffConstraints(ctx: SchemaDiffContext, o: Bounds | undefined, n: Bounds | undefined, location: string) {
  const before: Bounds = o ?? {};
  const after: Bounds = n ?? {};
  const found: string[] = [];
  for (const k of ['maxLength', 'maximum', 'maxItems'] as const) {
    const a = after[k];
    const b = before[k];
    if (a !== undefined && (b === undefined || a < b)) found.push(`${k} ${b ?? 'none'} -> ${a}`);
  }
  for (const k of ['minLength', 'minimum', 'minItems'] as const) {
    const a = after[k];
    const b = before[k];
    if (a !== undefined && (b === undefined || a > b)) found.push(`${k} ${b ?? 'none'} -> ${a}`);
  }
  if (after.pattern !== undefined && after.pattern !== before.pattern) {
    found.push(before.pattern === undefined ? `pattern added` : `pattern changed`);
  }
  for (const detail of found) {
    ctx.changes.push(makeChange('request-constraint-tightened', location, `constraint tightened: ${detail}`));
  }
}

function diffUnion(ctx: SchemaDiffContext, o: UnionSchema, n: UnionSchema, location: string, direction: Direction) {
  const { pairs, removed, added } = matchVariants(o, n, ctx.oldSchemas, ctx.newSchemas);
  for (const [i, j] of pairs) {
    const label = variantLabel(n, j, ctx.newSchemas);
    diffSchema(ctx, o.variants[i], n.variants[j], `${location}<${label}>`, direction);
  }
  for (const i of removed) {
    const label = variantLabel(o, i, ctx.oldSchemas);
    ctx.changes.push(makeChange(`${direction}-union-variant-removed`, location, `variant '${label}' removed`));
  }
  for (const j of added) {
    const label = variantLabel(n, j, ctx.newSchemas);
    ctx.changes.push(makeChange(`${direction}-union-variant-added`, location, `variant '${label}' added`));
  }
}

function diffObject(
  ctx: SchemaDiffContext,
  o: ObjectSchema,
  n: ObjectSchema,
  location: string,
  direction: Direction
): void {
  const oldProps = new Map(o.properties.map((p) => [p.name, p]));
  const newProps = new Map(n.properties.map((p) => [p.name, p]));

  for (const [name, oldProp] of oldProps) {
    const loc = `${location}.${name}`;
    const newProp = newProps.get(name);
    if (!newProp) {
      if (direction === 'request') {
        ctx.changes.push(makeChange('request-field-removed', loc, `field '${name}' removed from request`));
      } else if (oldProp.required) {
        ctx.changes.push(makeChange('response-field-removed', loc, `required field '${name}' removed from response`));
      } else {
        ctx.changes.push(
          makeChange('response-optional-field-removed', loc, `optional field '${name}' removed from response`)
        );
      }
      continue;
    }
    if (direction === 'request' && !oldProp.required && newProp.required) {
      ctx.changes.push(makeChange('request-field-required', loc, `field '${name}' is now required`));
    }
    if (direction === 'response' && oldProp.required && !newProp.required) {
      ctx.changes.push(makeChange('response-field-optional', loc, `response field '${name}' is now optional`));
    }
    diffSchema(ctx, oldProp.schema, newProp.schema, loc, direction);
  }

  for (const [name, newProp] of newProps) {
    if (oldProps.has(name)) continue;
    const loc = `${location}.${name}`;
    if (direction === 'response') {
      ctx.changes.push(makeChange('response-field-added', loc, `field '${name}' added to response`));
    } else if (newProp.required) {
      ctx.changes.push(makeChange('request-field-required', loc, `new required field '${name}' in request`));
    } else {
      ctx.changes.push(makeChange('request-field-added', loc, `optional field '${name}' added to request`));
    }
  }
}
