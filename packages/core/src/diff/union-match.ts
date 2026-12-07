import type { NamedSchema, Schema } from '../ir/types.js';
import { pascal } from '../naming/index.js';
import { describe, resolveSchema } from './schema-util.js';

type UnionSchema = Extract<Schema, { kind: 'union' }>;

/** Index pairs of matched variants (old, new), plus the unmatched indices on each side. */
export interface VariantMatch {
  pairs: [number, number][];
  removed: number[];
  added: number[];
}

interface VariantInfo {
  /** `$ref` name (component or hoisted inline schema). */
  ref?: string;
  /** Discriminator value, when the union declares a discriminator. */
  disc?: string;
  /** Type name of the resolved schema, used to pair anonymous variants. */
  shape: string;
}

function discriminatorValue(union: UnionSchema, variant: Schema, schemas: Record<string, NamedSchema>) {
  const disc = union.discriminator;
  if (!disc) return undefined;
  if (variant.kind === 'ref') {
    for (const [value, target] of Object.entries(disc.mapping)) {
      if (pascal(target.split('/').pop() ?? target) === variant.name) return value;
    }
  }
  const { schema } = resolveSchema(variant, schemas);
  if (schema.kind === 'object') {
    const prop = schema.properties.find((p) => p.name === disc.property);
    const propSchema = prop ? resolveSchema(prop.schema, schemas).schema : undefined;
    if (propSchema?.kind === 'enum' && propSchema.values.length === 1) return String(propSchema.values[0]);
  }
  // Without a mapping, OpenAPI uses the schema name as the discriminator value.
  return variant.kind === 'ref' ? variant.name : undefined;
}

function info(union: UnionSchema, variant: Schema, schemas: Record<string, NamedSchema>): VariantInfo {
  return {
    ref: variant.kind === 'ref' ? variant.name : undefined,
    disc: discriminatorValue(union, variant, schemas),
    shape: describe(resolveSchema(variant, schemas).schema),
  };
}

const isAnonymous = (v: VariantInfo) => v.ref === undefined && v.disc === undefined;

/**
 * Pairs the variants of two versions of a union: by `$ref` name, then by discriminator
 * value, then (for variants with neither) by type and finally by position. Two variants
 * whose discriminator values differ are never paired.
 */
export function matchVariants(
  o: UnionSchema,
  n: UnionSchema,
  oldSchemas: Record<string, NamedSchema>,
  newSchemas: Record<string, NamedSchema>
): VariantMatch {
  const oldInfo = o.variants.map((v) => info(o, v, oldSchemas));
  const newInfo = n.variants.map((v) => info(n, v, newSchemas));
  const pairs: [number, number][] = [];
  const usedOld = new Set<number>();
  const usedNew = new Set<number>();
  const pair = (i: number, j: number) => {
    pairs.push([i, j]);
    usedOld.add(i);
    usedNew.add(j);
  };
  const compatible = (a: VariantInfo, b: VariantInfo) =>
    a.disc === undefined || b.disc === undefined || a.disc === b.disc;

  const pass = (key: (v: VariantInfo) => string | undefined) => {
    oldInfo.forEach((ov, i) => {
      const k = key(ov);
      if (usedOld.has(i) || k === undefined) return;
      const j = newInfo.findIndex((nv, idx) => !usedNew.has(idx) && key(nv) === k && compatible(ov, nv));
      if (j >= 0) pair(i, j);
    });
  };
  pass((v) => v.ref);
  pass((v) => v.disc);
  pass((v) => (isAnonymous(v) ? v.shape : undefined));

  const restOld = oldInfo.flatMap((v, i) => (!usedOld.has(i) && isAnonymous(v) ? [i] : []));
  const restNew = newInfo.flatMap((v, j) => (!usedNew.has(j) && isAnonymous(v) ? [j] : []));
  for (let k = 0; k < Math.min(restOld.length, restNew.length); k++) pair(restOld[k], restNew[k]);

  pairs.sort((a, b) => a[0] - b[0]);
  return {
    pairs,
    removed: oldInfo.flatMap((_, i) => (usedOld.has(i) ? [] : [i])),
    added: newInfo.flatMap((_, j) => (usedNew.has(j) ? [] : [j])),
  };
}

/** Readable name of a union variant for locations and messages. */
export function variantLabel(union: UnionSchema, index: number, schemas: Record<string, NamedSchema>): string {
  const v = info(union, union.variants[index], schemas);
  if (v.ref) return v.ref;
  if (v.disc && union.discriminator) return `${union.discriminator.property}=${v.disc}`;
  return `#${index + 1} ${v.shape}`;
}
