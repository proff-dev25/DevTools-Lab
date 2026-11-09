export function charge(amountCents: number) {
  const STRIPE_KEY = process.env.STRIPE_KEY; // ENV001/ENV003: used, declared only in .env, missing from .env.example
  return { STRIPE_KEY, amountCents };
}
