// Supabase connection (the publishable key is safe to be public;
// row-level security in the database protects the data)
window.GG_CONFIG = {
  SUPABASE_URL: 'https://jvqrkimwvlfqkeopsdbl.supabase.co',
  SUPABASE_KEY: 'sb_publishable_-nqMsILciKpT58sdfOhF4Q_x8PkKGyu',
  CURRENCY: 'Rs',
  // Gym WhatsApp community (can be changed in Settings once 008_community_link.sql is run)
  COMMUNITY_URL: 'https://chat.whatsapp.com/KQdZ7ahp98YH2Xs5t7SlWZ',
  LOCALE: 'en-PK',
  // Dr Rasheed Wellness Clinic app: used only to import the doctor's details and signature (Settings → Medical supervisor)
  // The clinic's public page (timings, services, feedback), linked from gym.html
  CLINIC_PAGE: 'https://drrasheedwellnessclinic.vercel.app/feedback.html',
  CLINIC_URL: 'https://igaggkrsdhwczlcejkml.supabase.co',
  CLINIC_KEY: 'sb_publishable_A6yG_seBWEqHxyd-xRQbYw_JF5cFE-s',
};
