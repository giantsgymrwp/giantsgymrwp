// gym-staff-admin: lets the gym owner (and managers, for receptionists and trainers)
// add staff logins from the app's Staff screen.
//
// Creating a login needs Supabase's secret service key. It lives only here,
// inside Supabase, and never in the app. Supabase provides it to this
// function automatically, so there is nothing to paste in.
//
// Deploy: Supabase -> Edge Functions -> Deploy a new function -> Via Editor,
// name it  gym-staff-admin , paste this whole file, Deploy.

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply({ error: "Use POST" }, 405);
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Who is asking? Only an active owner or manager.
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token || !token.startsWith("eyJ")) {
      return reply({ error: "Please sign in again (the app didn't send your login, only the public key).", reason: "no_user_token" }, 401);
    }
    const { data: who, error: whoErr } = await admin.auth.getUser(token);
    if (whoErr || !who?.user) {
      return reply({ error: "Please sign in again (" + (whoErr?.message || "login not recognised") + ").", reason: "bad_user_token" }, 401);
    }
    const { data: me, error: meErr } = await admin.from("staff").select("role, active, gym_id").eq("id", who.user.id).maybeSingle();
    if (meErr) return reply({ error: "Database permission problem: " + meErr.message + ". Run supabase/004_service_access.sql in the SQL Editor." }, 500);
    if (!me || !["owner", "manager"].includes(me.role) || !me.active) return reply({ error: "Only the owner or a manager can manage logins." }, 403);
    // Managers handle receptionists and trainers; only the owner handles managers
    const allowedRoles = me.role === "owner" ? ["manager", "front_desk", "trainer"] : ["front_desk", "trainer"];

    const body = await req.json().catch(() => ({}));

    // ---- Add a new login ----
    if (body.action === "create") {
      const email = String(body.email || "").replace(/\s+/g, "").toLowerCase();
      const fullName = String(body.full_name || "").trim().replace(/\s+/g, " ");
      const phone = String(body.phone || "").trim() || null;
      const role = String(body.role || "");
      const section = body.section && role !== "manager" ? String(body.section) : null;
      const password = String(body.password || "");

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: "Enter a valid email address." }, 400);
      if (!fullName) return reply({ error: "Enter the staff member's name." }, 400);
      if (!allowedRoles.includes(role)) return reply({ error: me.role === "owner" ? "Choose Manager, Receptionist or Trainer." : "Managers can add receptionists and trainers only." }, 400);
      if (section && !["gents", "ladies"].includes(section)) return reply({ error: "Choose the Gents or Ladies section." }, 400);
      if (role === "front_desk" && !section) return reply({ error: "Choose the Gents or Ladies section for a receptionist." }, 400);
      if (password.length < 8) return reply({ error: "The password must be at least 8 characters." }, 400);

      const { data: made, error: makeErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (makeErr || !made?.user) {
        const taken = /already|registered|exists/i.test(makeErr?.message || "");
        return reply({ error: taken
          ? "This email already has a login. If it belongs to someone who left, turn their access back on in the staff list."
          : "Couldn't create the login: " + (makeErr?.message || "unknown error") }, 400);
      }

      const { error: staffErr } = await admin.from("staff").insert({
        id: made.user.id, gym_id: me.gym_id, full_name: fullName, phone, role, section, email, active: true,
      });
      if (staffErr) {
        await admin.auth.admin.deleteUser(made.user.id);   // don't leave a login with no staff record
        return reply({ error: "Couldn't save the staff record: " + staffErr.message }, 500);
      }
      return reply({ ok: true, id: made.user.id });
    }

    // ---- Set a new password for a staff member ----
    if (body.action === "reset_password") {
      const id = String(body.id || "");
      const password = String(body.password || "");
      if (password.length < 8) return reply({ error: "The password must be at least 8 characters." }, 400);
      const { data: target } = await admin.from("staff").select("gym_id, role").eq("id", id).maybeSingle();
      if (!target || target.gym_id !== me.gym_id) return reply({ error: "Staff member not found." }, 404);
      if (!allowedRoles.includes(target.role)) return reply({ error: "Only the owner can change this person's password." }, 403);
      const { error } = await admin.auth.admin.updateUserById(id, { password });
      if (error) return reply({ error: "Couldn't change the password: " + error.message }, 400);
      return reply({ ok: true });
    }

    return reply({ error: "Unknown request" }, 400);
  } catch (e) {
    return reply({ error: "Something went wrong: " + (e instanceof Error ? e.message : String(e)) }, 500);
  }
});
