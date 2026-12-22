// gym-push: sends each new app notification to the person's phones and computers,
// so it arrives even when the app is closed (web push).
//
// The database calls this function by itself for every new notification
// (supabase/052_push.sql). Its private keys are made on the first run and kept
// in the database (table push_config), so there is nothing to paste in.
//
// Deploy: Supabase -> Edge Functions -> Deploy a new function -> Via Editor,
// name it  gym-push , paste this whole file, Deploy.
// Then open the function's Details / Settings and switch OFF "Verify JWT"
// (Enforce JWT verification), and Save. The function checks its own secret instead.

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-gg-push",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// --- PUSH-LIB START (web push: RFC 8291 message encryption + RFC 8292 VAPID) ---
const te = new TextEncoder();
const b64u = (buf) => {
  const b = new Uint8Array(buf); let s = "";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const unb64u = (s) => {
  const t = String(s).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(t + "=".repeat((4 - (t.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, len * 8));
}
// new VAPID key pair: public key as base64url (65-byte point), private key as JWK
async function makeVapidKeys() {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  return { public: b64u(await crypto.subtle.exportKey("raw", kp.publicKey)), private: await crypto.subtle.exportKey("jwk", kp.privateKey) };
}
// "Authorization: vapid t=..., k=..." for one push service
async function vapidHeader(endpoint, keys, subject) {
  const head = b64u(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64u(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey("jwk", keys.private, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(head + "." + body));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${keys.public}`;
}
// encrypt the message for one device (aes128gcm). opts.salt / opts.serverKeys only for tests.
async function encryptPush(payload, p256dh, authSecret, opts = {}) {
  const uaPub = unb64u(p256dh), auth = unb64u(authSecret);
  const as = opts.serverKeys || await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(auth, shared, concat(te.encode("WebPush: info\0"), uaPub, asPub), 32);
  const salt = opts.salt || crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const plain = concat(typeof payload === "string" ? te.encode(payload) : payload, new Uint8Array([2]));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, plain));
  const rs = new Uint8Array([0, 0, 16, 0]);                              // record size 4096
  return concat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}
// --- PUSH-LIB END ---

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: cfg, error: cfgErr } = await admin.from("push_config").select("*").eq("id", 1).maybeSingle();
    if (cfgErr || !cfg) return reply({ error: "Run 052_push.sql in Supabase first." }, 500);

    // keys are made once, on the first run
    let keys = cfg.vapid_public && cfg.vapid_private ? { public: cfg.vapid_public, private: cfg.vapid_private } : null;
    if (!keys) {
      keys = await makeVapidKeys();
      await admin.from("push_config").update({ vapid_public: keys.public, vapid_private: keys.private }).eq("id", 1);
    }

    // the app asks for the public key (safe to share) before registering a device
    const url = new URL(req.url);
    if (req.method === "GET" || url.searchParams.has("key")) return reply({ key: keys.public });

    // everything else: only the database may call (it sends the secret)
    if (req.headers.get("x-gg-push") !== cfg.secret) return reply({ error: "Not allowed" }, 403);
    const { id, member } = await req.json().catch(() => ({}));
    // staff notifications (notifications) or member app notifications (member_notifications, 068)
    const table = member ? "member_notifications" : "notifications";
    if (!id) return reply({ error: "No notification" }, 400);

    const { data: n } = await admin.from(table).select("id, user_id, title, body, link, kind, gym_id").eq("id", id).maybeSingle();
    if (!n) return reply({ sent: 0, note: "notification gone" });
    const [{ data: subs }, { data: gym }, { count: unread }] = await Promise.all([
      admin.from("push_subscriptions").select("*").eq("user_id", n.user_id),
      admin.from("gyms").select("name").eq("id", n.gym_id).maybeSingle(),
      admin.from(table).select("id", { count: "exact", head: true }).eq("user_id", n.user_id).is("read_at", null),
    ]);
    const payload = JSON.stringify({ id: n.id, title: n.title, body: n.body || "", link: n.link || "", kind: n.kind, gym: gym?.name || "Giants Gym", unread: unread || 0, app: member ? "member" : "staff" });

    let sent = 0; const gone: string[] = []; const failed: string[] = [];
    await Promise.all((subs || []).map(async (s) => {
      try {
        const body = await encryptPush(payload, s.p256dh, s.auth);
        const res = await fetch(s.endpoint, {
          method: "POST",
          headers: {
            "Authorization": await vapidHeader(s.endpoint, keys, cfg.subject),
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            "TTL": "86400",
            "Urgency": "high",
          },
          body,
        });
        if (res.status === 404 || res.status === 410) gone.push(s.id);       // device unsubscribed / app removed
        else if (res.ok) { sent++; await admin.from("push_subscriptions").update({ last_ok: new Date().toISOString(), fails: 0 }).eq("id", s.id); }
        else { failed.push(`${res.status} ${(await res.text()).slice(0, 120)}`); await admin.from("push_subscriptions").update({ fails: (s.fails || 0) + 1 }).eq("id", s.id); }
      } catch (e) { failed.push(String(e).slice(0, 120)); }
    }));
    if (gone.length) await admin.from("push_subscriptions").delete().in("id", gone);
    await admin.from("push_subscriptions").delete().eq("user_id", n.user_id).gte("fails", 20);
    return reply({ sent, removed: gone.length, failed });
  } catch (e) {
    return reply({ error: String(e) }, 500);
  }
});
