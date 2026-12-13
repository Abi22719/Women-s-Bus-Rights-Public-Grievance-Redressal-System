import { describe, expect, it } from 'vitest';
import {
  createSupabaseClient,
  getSupabaseClient,
  getSupabaseConfigStatus,
  isSupabaseConfigured,
  supabase,
} from '../services/supabaseClient';

describe('Supabase frontend client configuration', () => {
  it('handles missing credentials safely without crashing UI imports', () => {
    const res = createSupabaseClient({});
    expect(res.isConfigured).toBe(false);
    expect(res.client).toBeNull();
    expect(res.error).toBeInstanceOf(Error);
    expect(res.error.code).toBe('SUPABASE_MISSING_CREDENTIALS');
    expect(res.error.message).toMatch(/VITE_SUPABASE_URL/);
    expect(res.error.message).toMatch(/VITE_SUPABASE_PUBLISHABLE_KEY/);
  });

  it('rejects placeholder values, malformed URLs, and forbidden secret keys', () => {
    const placeholder = createSupabaseClient({
      VITE_SUPABASE_URL: 'https://your-project-ref.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'your-supabase-publishable-key',
    });
    expect(placeholder.isConfigured).toBe(false);
    expect(placeholder.error.code).toBe('SUPABASE_MISSING_CREDENTIALS');

    const badUrl = createSupabaseClient({
      VITE_SUPABASE_URL: 'not-a-url',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_demo_key_12345',
    });
    expect(badUrl.isConfigured).toBe(false);
    expect(badUrl.error.code).toBe('SUPABASE_INVALID_URL');

    const secretKey = createSupabaseClient({
      VITE_SUPABASE_URL: 'https://abcxyz.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_forbidden_key',
    });
    expect(secretKey.isConfigured).toBe(false);
    expect(secretKey.error.code).toBe('SUPABASE_SECRET_KEY_FORBIDDEN');
  });

  it('initializes Supabase client cleanly when valid URL and publishable key are supplied', () => {
    const valid = createSupabaseClient({
      VITE_SUPABASE_URL: 'https://exampleproject.supabase.co/rest/v1/',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_valid_test_key',
    });
    expect(valid.isConfigured).toBe(true);
    expect(valid.error).toBeNull();
    expect(valid.client).toBeTruthy();
    expect(valid.client.supabaseUrl).toBe('https://exampleproject.supabase.co');
    expect(typeof valid.client.auth?.getSession).toBe('function');

    // Configured module singleton in frontend/.env initializes cleanly
    const status = getSupabaseConfigStatus();
    expect(isSupabaseConfigured).toBe(true);
    expect(status.configured).toBe(true);
    expect(supabase).toBeTruthy();
    expect(getSupabaseClient()).toBe(supabase);
  });
});
