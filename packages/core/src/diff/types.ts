/** How a change affects existing consumers of the API. */
export type ChangeSeverity = 'breaking' | 'non-breaking' | 'documentation';

/** Stable identifiers for each detection rule (used in JSON output and tests). */
export type ChangeRule =
  | 'path-removed'
  | 'operation-removed'
  | 'operation-added'
  | 'operation-deprecated'
  | 'summary-changed'
  | 'info-changed'
  | 'security-alternative-added'
  | 'security-alternative-removed'
  | 'security-scheme-added'
  | 'security-scheme-removed'
  | 'parameter-added'
  | 'parameter-removed'
  | 'parameter-required'
  | 'request-body-added'
  | 'request-body-removed'
  | 'request-body-required'
  | 'request-content-type-changed'
  | 'request-field-added'
  | 'request-field-removed'
  | 'request-field-required'
  | 'request-constraint-tightened'
  | 'request-nullable-added'
  | 'request-nullable-removed'
  | 'request-enum-value-added'
  | 'request-enum-value-removed'
  | 'request-union-variant-added'
  | 'request-union-variant-removed'
  | 'response-status-added'
  | 'response-status-removed'
  | 'response-body-added'
  | 'response-body-removed'
  | 'response-content-type-changed'
  | 'response-field-added'
  | 'response-field-removed'
  | 'response-field-optional'
  | 'response-optional-field-removed'
  | 'response-nullable-added'
  | 'response-nullable-removed'
  | 'response-enum-value-added'
  | 'response-enum-value-removed'
  | 'response-union-variant-added'
  | 'response-union-variant-removed'
  | 'type-changed';

export interface SpecChange {
  rule: ChangeRule;
  severity: ChangeSeverity;
  /** Where the change is, e.g. `GET /pets/{id} > response 200 > Pet.name`. */
  location: string;
  message: string;
}

export type SuggestedBump = 'major' | 'minor' | 'patch' | 'none';

export interface DiffReport {
  old: { title: string; version: string };
  new: { title: string; version: string };
  changes: SpecChange[];
  counts: Record<ChangeSeverity, number>;
  suggestedBump: SuggestedBump;
}
