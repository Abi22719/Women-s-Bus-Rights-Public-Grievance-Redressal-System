import { createClient } from '@supabase/supabase-js';

const PLACEHOLDER_MARKERS = ['your-project-ref', 'your-supabase-publishable-key', 'replace-with'];

function hasPlaceholderValue(value) {
  const lower = String(value || '').trim().toLowerCase();
  return PLACEHOLDER_MARKERS.some((marker) => lower.includes(marker));
}

function isForbiddenSecretKey(key) {
  const trimmed = String(key || '').trim();
  return /^sb_secret_/i.test(trimmed) || /service_role/i.test(trimmed);
}

function normalizeSupabaseProjectUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  // Support project root URL even if user pastes a /rest/v1/ REST endpoint
  return trimmed.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
}

/**
 * Initialize a Supabase browser client using Vite public environment variables only.
 * Never throws on import if credentials are unconfigured so existing UI routes continue working.
 */
export function createSupabaseClient(env = import.meta.env) {
  const supabaseUrl = normalizeSupabaseProjectUrl(env?.VITE_SUPABASE_URL);
  const publishableKey = String(
    env?.VITE_SUPABASE_PUBLISHABLE_KEY || env?.VITE_SUPABASE_ANON_KEY || ''
  ).trim();

  const missingVars = [];
  if (!supabaseUrl || hasPlaceholderValue(supabaseUrl)) {
    missingVars.push('VITE_SUPABASE_URL');
  }
  if (!publishableKey || hasPlaceholderValue(publishableKey)) {
    missingVars.push('VITE_SUPABASE_PUBLISHABLE_KEY');
  }

  if (missingVars.length > 0) {
    const error = new Error(
      `Supabase configuration missing: set ${missingVars.join(' and ')} in frontend/.env.`
    );
    error.code = 'SUPABASE_MISSING_CREDENTIALS';
    return { client: null, isConfigured: false, error };
  }

  if (!/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(supabaseUrl)) {
    const error = new Error(
      'Invalid VITE_SUPABASE_URL format. Expected an http(s):// Supabase project URL.'
    );
    error.code = 'SUPABASE_INVALID_URL';
    return { client: null, isConfigured: false, error };
  }

  if (isForbiddenSecretKey(publishableKey)) {
    const error = new Error(
      'Security error: Supabase Secret / service_role keys must never be used in frontend code.'
    );
    error.code = 'SUPABASE_SECRET_KEY_FORBIDDEN';
    return { client: null, isConfigured: false, error };
  }

  try {
    const client = createClient(supabaseUrl, publishableKey);
    return { client, isConfigured: true, error: null };
  } catch (err) {
    const error = new Error(
      `Failed to initialize Supabase client: ${err?.message || 'Unexpected error'}`
    );
    error.code = 'SUPABASE_INIT_FAILED';
    return { client: null, isConfigured: false, error };
  }
}

const initial = createSupabaseClient();

if (!initial.isConfigured && initial.error && import.meta.env?.MODE !== 'test') {
  console.warn('[Supabase]', initial.error.message);
}

export const supabase = initial.client;
export const isSupabaseConfigured = initial.isConfigured;
export const supabaseConfigError = initial.error;

export function getSupabaseConfigStatus() {
  return {
    configured: isSupabaseConfigured,
    error: supabaseConfigError ? supabaseConfigError.message : null,
    code: supabaseConfigError?.code || null,
  };
}

export function getSupabaseClient() {
  if (!supabase) {
    throw supabaseConfigError || new Error('Supabase client is not configured.');
  }
  return supabase;
}
