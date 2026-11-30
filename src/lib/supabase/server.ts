import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Server-only Supabase clients.
 *
 * `getSupabaseAdmin` uses the service role key, which must NEVER be exposed to
 * the browser. `getSupabaseUser` reads the signed-in owner's session cookie and
 * is what API routes use to refuse anonymous callers.
 */

export function supabaseAuthEnabled() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

/** The signed-in user, or null. Returns null in demo builds with no keys. */
export async function getSupabaseUser(): Promise<{ id: string } | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;

  const store = await cookies();
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => store.getAll(),
      // Route handlers only read the session; refreshing is done by proxy.ts.
      setAll: () => {},
    },
  });

  const { data } = await supabase.auth.getUser();
  return data.user ? { id: data.user.id } : null;
}

export function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;

  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
