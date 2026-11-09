import type { EnvDeclaration, TypeGuess } from './types.js';

const SECRET_NAME_RE =
  /SECRET|TOKEN|PASSWORD|PASSWD|PASSPHRASE|PRIVATE(_|)KEY|API_?KEY|APIKEY|_KEY$|CREDENTIAL|AUTH|COOKIE|DSN|WEBHOOK/i;
const URL_RE = /^[a-z][a-z0-9+.-]*:\/\//i;

export function isSecretName(name: string): boolean {
  return SECRET_NAME_RE.test(name);
}

/**
 * Guess a variable's type from its declared value (never from code semantics),
 * so the guess is stable and explainable.
 */
export function guessType(declarations: EnvDeclaration[], name: string): TypeGuess {
  const withValue = declarations.filter((d) => d.rawValue !== null);
  const value = withValue[0]?.rawValue ?? '';
  if (/^\d+$/.test(value)) return 'int';
  if (value === 'true' || value === 'false') return 'bool';
  if (URL_RE.test(value)) return 'url';
  if (name === 'PORT' || name.endsWith('_PORT')) return 'int';
  return 'string';
}

/** Values that clearly aren't real secrets (placeholders used in examples). */
export function isPlaceholderValue(value: string): boolean {
  return (
    value.includes('${{') ||
    value.startsWith('<') ||
    /^(changeme|xxx+|your[-_]|example)/i.test(value)
  );
}
