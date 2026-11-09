export function boot() {
  const DATABASE_URL = process.env.DATABASE_URL;
  const REDIS_URL = process.env.REDIS_URL; // ENV001: used but never declared anywhere
  const PORT = Number(process.env.PORT ?? '3000'); // ENV007: empty in .env, ENV005: int
  const JWT_SECRET = process.env.JWT_SECRET;
  return { DATABASE_URL, REDIS_URL, PORT, JWT_SECRET };
}
