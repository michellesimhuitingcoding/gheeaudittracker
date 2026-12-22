/* eslint-disable no-console -- a command-line test tool that prints its results */
// 50 concurrent signed-in users reading pages on the office LAN, with realistic pauses. Fictional sandbox data only.
// Usage: BASE=http://server:3100 USERS_PASSWORD=... ROUNDS=4 node scripts/load/read-load.mjs   (SOAK_MIN=60 repeats for that many minutes)
const B = process.env.BASE || "http://localhost:3100";
const USERS = ["partner","partner2","manager","manager2","senior_manager","assistant_manager","senior_1","senior_2","junior_1","junior_2","account_assistant","admin","audit_administrative","audit_admin_assistant","secretarial","secretarial_assistant"];
const PAGES = { partner: ["/", "/monitor", "/clients", "/jobs", "/workload", "/calendar"], default: ["/", "/jobs", "/clients", "/timesheet", "/calendar", "/open-jobs"] };
const ROUNDS = Number(process.env.SOAK_MIN ? 100000 : process.env.ROUNDS || 6);
const END = process.env.SOAK_MIN ? Date.now() + Number(process.env.SOAK_MIN) * 60_000 : Infinity;
async function login(email) {
  let jar = {};
  const take = (r) => { for (const c of r.headers.getSetCookie?.() ?? []) { const [kv] = c.split(";"); const i = kv.indexOf("="); jar[kv.slice(0, i)] = kv.slice(i + 1); } };
  const ck = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ");
  const c = await fetch(B + "/api/auth/csrf"); take(c); const { csrfToken } = await c.json();
  const r = await fetch(B + "/api/auth/callback/credentials", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", cookie: ck() }, body: new URLSearchParams({ csrfToken, email, password: process.env.USERS_PASSWORD ?? "Walkthru123", json: "true" }) });
  take(r);
  return ck;
}
const times = []; const errs = [];
async function user(i) {
  const key = USERS[i % USERS.length]; const ck = await login(`${key}@walk.test`);
  const pages = PAGES[key.startsWith("partner") ? "partner" : "default"];
  for (let r = 0; r < ROUNDS && Date.now() < END; r++) for (const p of pages) {
    const t = performance.now();
    try { const res = await fetch(B + p, { headers: { cookie: ck() }, redirect: "manual" }); await res.text(); times.push([p, performance.now() - t, res.status]); if (res.status >= 500) errs.push(`${key} ${p} ${res.status}`); }
    catch (e) { errs.push(`${key} ${p} ${e.message}`); }
    await new Promise((s) => setTimeout(s, 4000 + Math.random() * 8000));
  }
}
const t0 = performance.now();
await Promise.all(Array.from({ length: 50 }, (_, i) => user(i)));
const ok = times.filter((t) => t[2] < 400).map((t) => t[1]).sort((a, b) => a - b);
const q = (p) => Math.round(ok[Math.floor(ok.length * p)] ?? 0);
console.log(`requests ${times.length}, ok(<400) ${ok.length}, redirects/other ${times.filter((t)=>t[2]>=300&&t[2]<500).length}, server errors ${errs.length}, wall ${Math.round((performance.now()-t0)/1000)}s`);
console.log(`ms: median ${q(0.5)}, p90 ${q(0.9)}, p95 ${q(0.95)}, max ${Math.round(ok.at(-1) ?? 0)}`);
const per = {}; for (const [p, ms] of times) (per[p] ??= []).push(ms); for (const [p, a] of Object.entries(per)) { a.sort((x, y) => x - y); console.log(p.padEnd(14), "p90", Math.round(a[Math.floor(a.length * 0.9)])); }
console.log(errs.slice(0, 5));
