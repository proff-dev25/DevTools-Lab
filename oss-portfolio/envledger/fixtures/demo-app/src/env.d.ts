// Ambient typing for import.meta.env (as a Vite/Next-style app would provide).
interface ImportMetaEnv {
  readonly NEXT_PUBLIC_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
