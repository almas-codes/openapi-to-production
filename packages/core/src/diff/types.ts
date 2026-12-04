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
  | 'security-requirement-added'
  | 'security-requirement-removed'
  | 'parameter-added'
  | 'parameter-removed'
  | 'parameter-required'
  | 'request-body-added'
  | 'request-body-removed'
  | 'request-body-required'
  | 'request-field-added'
  | 'request-field-removed'
  | 'request-field-required'
  | 'response-status-added'
  | 'response-status-removed'
  | 'response-field-added'
  | 'response-field-removed'
  | 'response-optional-field-removed'
  | 'type-changed'
  | 'enum-value-added'
  | 'enum-value-removed'
  | 'union-variant-added'
  | 'union-variant-removed';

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
