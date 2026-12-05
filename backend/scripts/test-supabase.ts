/**
 * Checks that the backend can reach your Supabase project and that schema.sql was applied.
 * Run from the backend folder:  npm run supabase:test
 */
import { getSupabase, supabaseConfigured } from '../src/config/supabase';

const TABLES = [
  'patients',
  'users',
  'devices',
  'measurements',
  'ecg_batches',
  'queue',
  'incoming_ambulance',
  'activity_log',
  'alerts',
  'referrals',
  'synced_readings',
  'doctor_assignments',
  'consultations',
];

async function main(): Promise<void> {
  if (!supabaseConfigured) {
    console.error('FAIL  SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are missing in backend/.env');
    process.exit(1);
  }

  const supabase = getSupabase();
  let failed = 0;

  for (const table of TABLES) {
    const { count, error } = await supabase.from(table).select('*', { count: 'exact', head: true });
    if (error) {
      failed++;
      console.error(`FAIL  ${table}: ${error.message}`);
    } else {
      console.log(`OK    ${table} (${count ?? 0} rows)`);
    }
  }

  if (failed > 0) {
    console.error(`\n${failed} table(s) failed. Check the URL/key, and that schema.sql was run in the SQL Editor.`);
    process.exit(1);
  }
  console.log('\nSupabase connection and schema look good.');
}

main().catch((err) => {
  console.error('FAIL ', err instanceof Error ? err.message : err);
  process.exit(1);
});
