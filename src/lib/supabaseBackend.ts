import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Backend } from './backend';
import { $t } from '@shared/i18n.ts';

export class SupabaseBackend implements Backend {
  readonly demo = false;
  private sb: SupabaseClient;
  private currentUid: string | null = null;
  private authListeners = new Set<(uid: string | null) => void>();

  constructor(url: string, key: string) {
    this.sb = createClient(url, key, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' } });
  }

  async init() {
    const { data } = await this.sb.auth.getSession();
    this.currentUid = data.session?.user.id ?? null;
    this.sb.auth.onAuthStateChange((_event, session) => {
      const next = session?.user.id ?? null;
      if (next === this.currentUid) return;
      this.currentUid = next;
      this.authListeners.forEach((cb) => cb(next));
    });
  }

  uid() {
    return this.currentUid;
  }

  onAuthChange(cb: (uid: string | null) => void) {
    this.authListeners.add(cb);
    return () => void this.authListeners.delete(cb);
  }

  async signIn(nextPath: string) {
    const { error } = await this.sb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${location.origin}${nextPath}` },
    });
    if (error) throw new Error(error.message);
  }

  async signOut() {
    await this.sb.auth.signOut();
  }

  async rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.sb.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data as T;
  }

  subscribe(gameId: string, cb: () => void) {
    const channel = this.sb
      .channel(`game:${gameId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'games', filter: `id=eq.${gameId}` }, () => cb())
      .subscribe();
    // Если телефон спал, обновимся при возвращении на вкладку.
    const onVisible = () => document.visibilityState === 'visible' && cb();
    document.addEventListener('visibilitychange', onVisible);
    // Живые обновления приходят только хосту и участникам (таблица игр закрыта от посторонних).
    // Тем, кто открыл приглашение и ещё не записался, страница обновляется раз в 30 секунд.
    const poll = window.setInterval(() => { if (document.visibilityState === 'visible') cb(); }, 30_000);
    return () => {
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisible);
      void this.sb.removeChannel(channel);
    };
  }

  async uploadPhoto(blob: Blob) {
    const uid = this.currentUid;
    if (!uid) throw new Error($t('Нужно войти'));
    const ext = blob.type === 'image/jpeg' ? 'jpg' : 'png';
    const path = `${uid}/${Date.now()}.${ext}`;
    const { error } = await this.sb.storage.from('photos').upload(path, blob, { contentType: blob.type || 'image/png', upsert: false });
    if (error) throw new Error(error.message);
    return this.sb.storage.from('photos').getPublicUrl(path).data.publicUrl;
  }
}
