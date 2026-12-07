import { makeChange } from './rules.js';
import type { SpecChange } from './types.js';

const label = (alt: string[]) => (alt.length > 0 ? alt.join(' + ') : 'no auth');
const quoteAll = (schemes: string[]) => schemes.map((s) => `'${s}'`).join(', ');
const isSubset = (a: string[], b: string[]) => a.every((s) => b.includes(s));

/** Dedupes alternatives by their sorted scheme set. No requirements means one anonymous alternative. */
function normalize(reqs: string[][]): Map<string, string[]> {
  const list = reqs.length > 0 ? reqs : [[]];
  const map = new Map<string, string[]>();
  for (const alt of list) {
    const sorted = [...new Set(alt)].sort();
    map.set(sorted.join('&'), sorted);
  }
  return map;
}

/**
 * Compares the security of one operation. Requirements are a list of alternatives (OR),
 * each a set of schemes that must all be satisfied (AND). Removing an alternative or adding a
 * scheme to an existing one is breaking; adding an alternative or dropping a scheme from one is not.
 * @param ctx receives the changes
 * @param oldReqs effective requirements in the base spec
 * @param newReqs effective requirements in the candidate spec
 * @param key operation key used as the change location
 */
export function diffSecurity(
  ctx: { changes: SpecChange[] },
  oldReqs: string[][],
  newReqs: string[][],
  key: string
): void {
  const oldMap = normalize(oldReqs);
  const newMap = normalize(newReqs);
  const removed = [...oldMap].filter(([k]) => !newMap.has(k)).map(([, alt]) => alt);
  const added = [...newMap].filter(([k]) => !oldMap.has(k)).map(([, alt]) => alt);

  // An alternative that gained schemes shows up as a removed subset plus an added superset.
  for (const oldAlt of [...removed]) {
    const idx = added.findIndex((n) => n.length > oldAlt.length && isSubset(oldAlt, n));
    if (idx < 0) continue;
    const [newAlt] = added.splice(idx, 1);
    removed.splice(removed.indexOf(oldAlt), 1);
    const extra = newAlt.filter((s) => !oldAlt.includes(s));
    ctx.changes.push(
      makeChange('security-scheme-added', key, `${quoteAll(extra)} now also required (was ${label(oldAlt)})`)
    );
  }
  for (const oldAlt of [...removed]) {
    const idx = added.findIndex((n) => n.length < oldAlt.length && isSubset(n, oldAlt));
    if (idx < 0) continue;
    const [newAlt] = added.splice(idx, 1);
    removed.splice(removed.indexOf(oldAlt), 1);
    const dropped = oldAlt.filter((s) => !newAlt.includes(s));
    ctx.changes.push(
      makeChange('security-scheme-removed', key, `${quoteAll(dropped)} no longer required (was ${label(oldAlt)})`)
    );
  }
  for (const alt of removed) {
    ctx.changes.push(makeChange('security-alternative-removed', key, `security option '${label(alt)}' removed`));
  }
  for (const alt of added) {
    ctx.changes.push(makeChange('security-alternative-added', key, `security option '${label(alt)}' added`));
  }
}
