import type { NamedSchema, Schema } from '../ir/types.js';

const MAX_REF_HOPS = 20;

/** Follows `ref` schemas to their target. `nullable` is true if any hop on the way is nullable. */
export function resolveSchema(
  schema: Schema,
  schemas: Record<string, NamedSchema>
): { schema: Schema; nullable: boolean } {
  let current = schema;
  let nullable = Boolean(schema.nullable);
  for (let hops = 0; current.kind === 'ref' && hops < MAX_REF_HOPS; hops++) {
    const target = schemas[current.name];
    if (!target) break;
    current = target.schema;
    nullable ||= Boolean(current.nullable);
  }
  return { schema: current, nullable };
}

/** Short human-readable name of a schema's type. */
export function describe(schema: Schema): string {
  if (schema.kind === 'primitive') return schema.type;
  if (schema.kind === 'ref') return schema.name;
  return schema.kind;
}
