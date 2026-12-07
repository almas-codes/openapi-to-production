import type { ChangeRule, ChangeSeverity, SpecChange, SuggestedBump } from './types.js';

/**
 * Severity of each rule. Changing an entry here changes CI exit behaviour, so keep it deliberate.
 *
 * Direction matters. In a request the server reads the value, so narrowing what it accepts
 * (removing an enum value or union variant, dropping `nullable`, tightening a constraint)
 * breaks existing clients. In a response the client reads the value, so widening what it can
 * receive (a new enum value or union variant, `nullable` added, a field made optional) breaks
 * clients that handle every case, such as exhaustive switches. There is no separate warning
 * level: such response widenings are classed as breaking and suggest a major bump.
 */
export const RULE_SEVERITY: Record<ChangeRule, ChangeSeverity> = {
  'path-removed': 'breaking',
  'operation-removed': 'breaking',
  'operation-added': 'non-breaking',
  'operation-deprecated': 'documentation',
  'summary-changed': 'documentation',
  'info-changed': 'documentation',
  'security-alternative-added': 'non-breaking',
  'security-alternative-removed': 'breaking',
  'security-scheme-added': 'breaking',
  'security-scheme-removed': 'non-breaking',
  'parameter-added': 'non-breaking',
  'parameter-removed': 'non-breaking',
  'parameter-required': 'breaking',
  'request-body-added': 'non-breaking',
  'request-body-removed': 'non-breaking',
  'request-body-required': 'breaking',
  'request-content-type-changed': 'breaking',
  'request-field-added': 'non-breaking',
  'request-field-removed': 'non-breaking',
  'request-field-required': 'breaking',
  'request-constraint-tightened': 'breaking',
  'request-nullable-added': 'non-breaking',
  'request-nullable-removed': 'breaking',
  'request-enum-value-added': 'non-breaking',
  'request-enum-value-removed': 'breaking',
  'request-union-variant-added': 'non-breaking',
  'request-union-variant-removed': 'breaking',
  'response-status-added': 'non-breaking',
  'response-status-removed': 'breaking',
  'response-body-added': 'non-breaking',
  'response-body-removed': 'breaking',
  'response-content-type-changed': 'breaking',
  'response-field-added': 'non-breaking',
  'response-field-removed': 'breaking',
  'response-field-optional': 'breaking',
  'response-optional-field-removed': 'non-breaking',
  'response-nullable-added': 'breaking',
  'response-nullable-removed': 'non-breaking',
  'response-enum-value-added': 'breaking',
  'response-enum-value-removed': 'non-breaking',
  'response-union-variant-added': 'breaking',
  'response-union-variant-removed': 'non-breaking',
  'type-changed': 'breaking',
};

/** Builds a change, taking its severity from {@link RULE_SEVERITY}. */
export function makeChange(rule: ChangeRule, location: string, message: string): SpecChange {
  return { rule, severity: RULE_SEVERITY[rule], location, message };
}

const SEVERITY_ORDER: Record<ChangeSeverity, number> = { breaking: 0, 'non-breaking': 1, documentation: 2 };

/** Sorts changes by severity, then location, so reports are deterministic. */
export function sortChanges(changes: SpecChange[]): SpecChange[] {
  return [...changes].sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      a.location.localeCompare(b.location) ||
      a.rule.localeCompare(b.rule) ||
      a.message.localeCompare(b.message)
  );
}

/** Semver rule: any breaking change means major, additions mean minor, docs-only means patch. */
export function suggestBump(changes: SpecChange[]): SuggestedBump {
  if (changes.some((c) => c.severity === 'breaking')) return 'major';
  if (changes.some((c) => c.severity === 'non-breaking')) return 'minor';
  if (changes.some((c) => c.severity === 'documentation')) return 'patch';
  return 'none';
}
