import type { NamedSchema, Schema } from '../ir/types.js';
import { makeChange } from './rules.js';
import type { SpecChange } from './types.js';

/** `request`: the server reads this value. `response`: the client reads this value. */
export type Direction = 'request' | 'response';

export interface SchemaDiffContext {
  oldSchemas: Record<string, NamedSchema>;
  newSchemas: Record<string, NamedSchema>;
  changes: SpecChange[];
  /** Ref pairs already compared, so recursive models terminate. */
  visited: Set<string>;
}

type ObjectSchema = Extract<Schema, { kind: 'object' }>;

const MAX_REF_HOPS = 20;

function resolve(schema: Schema, schemas: Record<string, NamedSchema>): Schema {
  let current = schema;
  for (let hops = 0; current.kind === 'ref' && hops < MAX_REF_HOPS; hops++) {
    const target = schemas[current.name];
    if (!target) return current;
    current = target.schema;
  }
  return current;
}

function describe(schema: Schema): string {
  if (schema.kind === 'primitive') return schema.type;
  if (schema.kind === 'ref') return schema.name;
  return schema.kind;
}

function variantKey(schema: Schema): string {
  return describe(schema);
}

/** Compares two schemas and records every change found under `location`. */
export function diffSchema(
  ctx: SchemaDiffContext,
  oldSchema: Schema,
  newSchema: Schema,
  location: string,
  direction: Direction
): void {
  if (oldSchema.kind === 'ref' && newSchema.kind === 'ref') {
    const key = `${oldSchema.name}>${newSchema.name}>${direction}`;
    if (ctx.visited.has(key)) return;
    ctx.visited.add(key);
  }

  const o = resolve(oldSchema, ctx.oldSchemas);
  const n = resolve(newSchema, ctx.newSchemas);

  if (o.kind !== n.kind || (o.kind === 'primitive' && n.kind === 'primitive' && o.type !== n.type)) {
    ctx.changes.push(makeChange('type-changed', location, `type changed from ${describe(o)} to ${describe(n)}`));
    return;
  }

  if (o.kind === 'object' && n.kind === 'object') {
    diffObject(ctx, o, n, location, direction);
  } else if (o.kind === 'array' && n.kind === 'array') {
    diffSchema(ctx, o.items, n.items, `${location}[]`, direction);
  } else if (o.kind === 'enum' && n.kind === 'enum') {
    const oldValues = new Set(o.values.map(String));
    const newValues = new Set(n.values.map(String));
    for (const v of oldValues) {
      if (!newValues.has(v)) ctx.changes.push(makeChange('enum-value-removed', location, `enum value '${v}' removed`));
    }
    for (const v of newValues) {
      if (!oldValues.has(v)) ctx.changes.push(makeChange('enum-value-added', location, `enum value '${v}' added`));
    }
  } else if (o.kind === 'union' && n.kind === 'union') {
    const oldKeys = new Set(o.variants.map(variantKey));
    const newKeys = new Set(n.variants.map(variantKey));
    for (const k of oldKeys) {
      if (!newKeys.has(k)) ctx.changes.push(makeChange('union-variant-removed', location, `variant '${k}' removed`));
    }
    for (const k of newKeys) {
      if (!oldKeys.has(k)) ctx.changes.push(makeChange('union-variant-added', location, `variant '${k}' added`));
    }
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
