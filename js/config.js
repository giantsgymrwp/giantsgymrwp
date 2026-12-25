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

// ---- Test version ----
// Only the addresses below use the live database. Any other address (the test site, previews) uses
// the separate TEST database, so trying things there can never touch real members.
// If the gym gets its own web address one day, add it to LIVE_SITES first.
(function () {
  const LIVE_SITES = ['giantsgymrwp.vercel.app'];
  const TEST_DB = { url: '', key: '' };          // the TEST project's address and publishable key
  if (LIVE_SITES.includes(location.hostname)) return;
  const C = window.GG_CONFIG, ready = !!(TEST_DB.url && TEST_DB.key);
  C.TEST = true;
  C.SUPABASE_URL = TEST_DB.url || 'https://test-not-connected.invalid';
  C.SUPABASE_KEY = TEST_DB.key || 'none';
  C.COMMUNITY_URL = '';
  C.CLINIC_URL = ''; C.CLINIC_KEY = '';     // never talks to the clinic app
  const link = document.querySelector('link[rel="manifest"]');
  if (link) link.href = link.getAttribute('href').replace(/^(manifest|member)\.webmanifest$/, '$1.test.webmanifest');
  const apple = document.querySelector('meta[name="apple-mobile-web-app-title"]'); if (apple) apple.content = 'Gym TEST';
  document.title = 'TEST · ' + document.title;
  const tag = document.createElement('div');
  tag.setAttribute('role', 'note');
  tag.textContent = ready ? 'TEST VERSION' : 'TEST VERSION · database not connected yet';
  tag.style.cssText = 'position:fixed;left:50%;top:env(safe-area-inset-top,0);transform:translateX(-50%);z-index:2147483000;pointer-events:none;'
    + 'background:#ffd400;color:#111;font:800 10px/1 Montserrat,system-ui,sans-serif;letter-spacing:.06em;padding:4px 10px 5px;border-radius:0 0 8px 8px;white-space:nowrap';
  document.body.appendChild(tag);
})();
