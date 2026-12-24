export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const TG_BOT = (import.meta.env.VITE_TG_BOT as string | undefined) || 'DraftCatkaBot';
export const IS_DEMO = !SUPABASE_URL || !SUPABASE_ANON_KEY || import.meta.env.VITE_DEMO === '1';

export interface Backend {
  readonly demo: boolean;
  init(): Promise<void>;
  uid(): string | null;
  onAuthChange(cb: (uid: string | null) => void): () => void;
  signIn(nextPath: string): Promise<void>;
  signOut(): Promise<void>;
  rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T>;
  subscribe(gameId: string, cb: () => void): () => void;
  uploadPhoto(blob: Blob): Promise<string>;
}

let instance: Backend | null = null;

export async function createBackend(): Promise<Backend> {
  if (instance) return instance;
  if (IS_DEMO) {
    const { DemoBackend } = await import('../demo/demoBackend');
    instance = new DemoBackend();
  } else {
    const { SupabaseBackend } = await import('./supabaseBackend');
    instance = new SupabaseBackend(SUPABASE_URL!, SUPABASE_ANON_KEY!);
  }
  await instance.init();
  return instance;
}

export function backend(): Backend {
  if (!instance) throw new Error('backend not ready');
  return instance;
}
