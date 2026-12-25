// gym-member-admin: switches member app logins on and off, and sets their 6-digit PIN.
// The administrator (owner) and managers can do it for anyone; a receptionist can give a login or a
// new PIN to members of their own section (for "Request my login"). "bulk_enable" (administrator /
// manager) gives logins to many active members at once and returns their PINs one time only.
//
// Members sign in on member.html with their phone number + PIN. Behind the scenes the login is
// "<phone digits>@member.giantsgym.app" with a password made from the PIN. No email is ever sent.
//
// Deploy: Supabase -> Edge Functions -> Deploy a new function -> Via Editor,
// name it  gym-member-admin , paste this whole file, Deploy.

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// Same rules as member.html — keep them in step
export const phoneDigits = (p: string) => {
  let d = String(p || "").replace(/\D/g, "");
  if (d.startsWith("0092")) d = d.slice(2);
  if (d.startsWith("03") && d.length === 11) d = "92" + d.slice(1);
  if (d.startsWith("3") && d.length === 10) d = "92" + d;
  return d;
};
const loginEmail = (p: string) => `${phoneDigits(p)}@member.giantsgym.app`;
const pinPassword = (pin: string) => `gg#${pin}#member`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply({ error: "Use POST" }, 405);
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token.startsWith("eyJ")) return reply({ error: "Please sign in again." }, 401);
    const { data: who, error: whoErr } = await admin.auth.getUser(token);
    if (whoErr || !who?.user) return reply({ error: "Please sign in again." }, 401);
    const { data: me } = await admin.from("staff").select("role, active, gym_id, section").eq("id", who.user.id).maybeSingle();
    const boss = !!me && me.active && ["owner", "manager"].includes(me.role);
    const desk = !!me && me.active && me.role === "front_desk";
    if (!boss && !desk) return reply({ error: "Only the administrator, a manager or reception can manage member logins." }, 403);

    const body = await req.json().catch(() => ({}));

    // ---- many at once: active members with a mobile number and no login yet ----
    if (body.action === "bulk_enable") {
      if (!boss) return reply({ error: "Only the administrator or a manager can give logins to everyone." }, 403);
      const limit = Math.min(Math.max(Number(body.limit) || 25, 1), 40);
      let q = admin.from("members").select("id, full_name, phone, section, user_id, app_login, is_test")
        .eq("gym_id", me.gym_id).eq("active", true).or("app_login.is.null,app_login.eq.false").not("phone", "is", null).order("full_name").limit(limit * 3);
      if (body.section) q = q.eq("section", body.section);
      const { data: list, error: lErr } = await q;
      if (lErr) return reply({ error: lErr.message }, 500);
      const done: unknown[] = [], skipped: unknown[] = [];
      for (const m of list || []) {
        if (done.length >= limit) break;
        if ((m as { is_test?: boolean }).is_test) continue;
        const digits = phoneDigits(m.phone || "");
        if (!/^92\d{10}$/.test(digits)) { skipped.push({ id: m.id, name: m.full_name, why: "mobile number looks wrong" }); continue; }
        let pin = "";
        do { pin = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000); } while (/^(\d)\1{5}$/.test(pin) || pin === "123456");
        const email = loginEmail(m.phone);
        let userId = m.user_id as string | null;
        if (userId) {
          const { error } = await admin.auth.admin.updateUserById(userId, { email, password: pinPassword(pin), email_confirm: true, ban_duration: "none" });
          if (error) { skipped.push({ id: m.id, name: m.full_name, why: /already|exists/i.test(error.message) ? "another member has the same mobile" : error.message }); continue; }
        } else {
          const { data: made, error } = await admin.auth.admin.createUser({ email, password: pinPassword(pin), email_confirm: true, user_metadata: { member_id: m.id, kind: "member" } });
          if (error || !made?.user) { skipped.push({ id: m.id, name: m.full_name, why: /already|exists/i.test(error?.message || "") ? "another member has the same mobile" : (error?.message || "error") }); continue; }
          userId = made.user.id;
        }
        await admin.from("members").update({ user_id: userId, app_login: true }).eq("id", m.id);
        done.push({ id: m.id, name: m.full_name, phone: m.phone, section: m.section, pin });
      }
      const { count: left } = await admin.from("members").select("id", { count: "exact", head: true })
        .eq("gym_id", me.gym_id).eq("active", true).or("app_login.is.null,app_login.eq.false").not("phone", "is", null);
      return reply({ ok: true, done, skipped, left: left ?? 0 });
    }

    const { data: m } = await admin.from("members").select("id, gym_id, full_name, phone, user_id, app_login, active, section")
      .eq("id", String(body.member_id || "")).maybeSingle();
    if (!m || m.gym_id !== me.gym_id) return reply({ error: "Member not found." }, 404);
    if (m.user_id) {   // a staff member's own workout profile (076): its login is the staff login, never touch it
      const { data: st } = await admin.from("staff").select("id").eq("id", m.user_id).maybeSingle();
      if (st) return reply({ error: "This is a staff member's own workout profile; its login is their staff login." }, 400);
    }
    if (!boss) {
      if (body.action === "disable") return reply({ error: "Only the administrator or a manager can turn a login off." }, 403);
      if (me.section && m.section && me.section !== m.section) return reply({ error: "This member is in the other section." }, 403);
    }

    if (body.action === "enable" || body.action === "reset_pin") {
      const pin = String(body.pin || "");
      if (!/^\d{6}$/.test(pin)) return reply({ error: "The PIN must be 6 digits." }, 400);
      if (/^(\d)\1{5}$/.test(pin) || ["123456", "654321", "012345"].includes(pin)) return reply({ error: "Choose a less obvious PIN." }, 400);
      if (!m.active) return reply({ error: "This member is not active." }, 400);
      const digits = phoneDigits(m.phone || "");
      if (!/^92\d{10}$/.test(digits) && !(digits.length >= 10 && digits.length <= 15)) {
        return reply({ error: "Add the member's mobile number first (Fix details), e.g. 0300 1234567." }, 400);
      }
      const email = loginEmail(m.phone);
      let userId = m.user_id as string | null;
      if (userId) {
        const { error } = await admin.auth.admin.updateUserById(userId, { email, password: pinPassword(pin), email_confirm: true, ban_duration: "none" });
        if (error) return reply({ error: /already|registered|exists/i.test(error.message) ? "Another member already uses this phone number for the app." : "Couldn't update the login: " + error.message }, 400);
      } else {
        const { data: made, error } = await admin.auth.admin.createUser({ email, password: pinPassword(pin), email_confirm: true, user_metadata: { member_id: m.id, kind: "member" } });
        if (error || !made?.user) {
          return reply({ error: /already|registered|exists/i.test(error?.message || "")
            ? "Another member already uses this phone number for the app. Each login needs its own mobile number."
            : "Couldn't create the login: " + (error?.message || "unknown error") }, 400);
        }
        userId = made.user.id;
      }
      const { error: upErr } = await admin.from("members").update({ user_id: userId, app_login: true }).eq("id", m.id);
      if (upErr) return reply({ error: "Couldn't save: " + upErr.message + ". Run 039_member_app.sql in Supabase first." }, 500);
      return reply({ ok: true, phone: m.phone });
    }

    if (body.action === "disable") {
      await admin.from("members").update({ app_login: false }).eq("id", m.id);
      if (m.user_id) await admin.auth.admin.updateUserById(m.user_id, { ban_duration: "876000h" });
      return reply({ ok: true });
    }

    return reply({ error: "Unknown request" }, 400);
  } catch (e) {
    return reply({ error: "Something went wrong: " + (e instanceof Error ? e.message : String(e)) }, 500);
  }
});
