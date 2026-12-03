import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const rawKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

export const isSupabaseConfigured =
  rawUrl.startsWith('http') &&
  rawKey.length > 10 &&
  !rawUrl.toLowerCase().includes('your_project_id') &&
  !rawKey.toLowerCase().includes('your_supabase_anon_key');

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawKey)
  : null;
