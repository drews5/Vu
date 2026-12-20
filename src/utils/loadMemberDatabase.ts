import { PostgrestClient } from '@supabase/postgrest-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './supabaseConfig';

// Member sessions are checked in the existing RPCs using the opaque token
// in the request body. Only the realtime player needs the full Supabase SDK.
// Import the REST client with the route, so login needs no extra JS round trip.
let database: PostgrestClient | undefined;

export async function loadMemberDatabase() {
  return database ??= new PostgrestClient(SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1', {
    schema: 'public',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY },
    timeout: 20000,
  });
}
