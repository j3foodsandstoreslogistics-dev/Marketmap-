import { createClient } from '@supabase/supabase-js';

const getEnv = (key: string): string | undefined => {
  const value = (import.meta as any).env?.[key];
  if (typeof value === 'string') {
    // Remove surrounding quotes if they exist (common in some environment loaders)
    return value.replace(/^["'](.+)["']$/, '$1').trim();
  }
  return value;
};

const rawUrl = getEnv('VITE_SUPABASE_URL');
const rawKey = getEnv('VITE_SUPABASE_ANON_KEY');

const supabaseUrl = (rawUrl && rawUrl.startsWith('http')) ? rawUrl : 'https://qmlxobgeofpwloztjoai.supabase.co';
const supabaseAnonKey = (rawKey && rawKey.length > 20) ? rawKey : 'sb_publishable_wUK7uQWyM7hcF9FmxSRL4A_hfu7dK37';

if (!supabaseUrl.startsWith('http')) {
  console.error('Invalid Supabase URL detected despite fallback:', supabaseUrl);
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

// Authentication Helpers
export const signInDemo = async (role: 'admin' | 'marketer') => {
  const email = role === 'admin' ? 'admin.demo@marketmap.pro' : 'marketer.demo@marketmap.pro';
  const password = 'demoPassword123';
  return supabase.auth.signInWithPassword({ email, password });
};

export const signInEmail = (email: string, password: string) => 
  supabase.auth.signInWithPassword({ email, password });

export const signUpEmail = (email: string, password: string) => 
  supabase.auth.signUp({ email, password });

export const signIn = () => supabase.auth.signInWithOAuth({ provider: 'google' });

export const logOut = async () => {
  return supabase.auth.signOut();
};

// Activity Logging
export const logActivity = async (userId: string, action: string, details?: any) => {
  try {
    const { error } = await supabase
      .from('logs')
      .insert([
        { 
          user_id: userId, 
          action, 
          details: details ? JSON.stringify(details) : null,
          timestamp: new Date().toISOString()
        }
      ]);
    if (error) throw error;
  } catch (err) {
    console.error("Failed to log activity:", err);
  }
};
