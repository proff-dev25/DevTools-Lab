export function workerConfig() {
  const MAX_RETRIES = Number(process.env.MAX_RETRIES ?? '3'); // ENV005: int
  const NODE_ENV = process.env.NODE_ENV; // declared in Dockerfile, used → clean
  return { MAX_RETRIES, NODE_ENV };
}
