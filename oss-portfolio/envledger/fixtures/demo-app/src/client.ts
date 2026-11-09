export function apiBase(): string {
  const API_URL = import.meta.env.NEXT_PUBLIC_API_URL; // ENV001: undeclared anywhere
  return API_URL ?? '/api';
}
