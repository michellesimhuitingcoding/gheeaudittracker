/* eslint-disable */
// 10 staff using the system at the same time on the office or temporary server: pages are read with short pauses, and
// timesheet entries and job notes are saved for real. FICTIONAL TRIAL DATABASE ONLY. Never point this at live data.
//
// Run (see docs/windows-10-user-test-guide.md):
//   set BASE=http://localhost:3000
//   set ACCOUNTS_CSV=C:\ghee-trial\PRIVATE-trial-accounts.csv      (the private password file, columns: Card,Name,Role,Login,Password,...)
//   set ROUNDS=4                                                     (optional, default 4; one round is about 1 minute)
//   set SHARED_JOB=<id of one audit job all note-writers can open>   (optional: makes everybody write to the SAME job at once)
//   node scripts\load\mixed-10-users.cjs
// Needs the Playwright test tool installed OUTSIDE the app (see the guide). The app itself gets no new dependency.
const fs = require("fs");
const { chromium } = require("playwright");

const BASE = (process.env.BASE || "http://localhost:3000").replace(/\/$/, "");
const CSV = process.env.ACCOUNTS_CSV;
const ROUNDS = Number(process.env.ROUNDS || 4);
const SHARED_JOB = process.env.SHARED_JOB || "";
const RUN = Date.now().toString(36);
if (!CSV) { console.error("Set ACCOUNTS_CSV to the private accounts file."); process.exit(2); }
const accounts = fs.readFileSync(CSV, "utf8").trim().split(/\r?\n/).slice(1).map((l) => l.split(",")).filter((c) => /^T\d\d$/.test(c[0])).slice(0, 10)
  .map((c) => ({ card: c[0], role: c[2], email: c[3], password: c[4] }));
if (accounts.length === 0) { console.error("No T01 to T10 rows found in the accounts file."); process.exit(2); }

const pause = () => new Promise((r) => setTimeout(r, 2000 + Math.random() * 4000));
const lat = { login: [], first: [], read: [], tsave: [], nsave: [] }; const byPage = {}; const errs = []; const claims = { ts: 0, note: 0 };
const BAD = /Application error|Internal Server Error|Unhandled Runtime Error|Something went wrong/i;

async function user(browser, a) {
  const mine = new Set(); // rounds in which this user saw its own timesheet save
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage(); p.setDefaultTimeout(45000);
  await p.goto(BASE + "/login", { waitUntil: "networkidle" });
  await p.fill("input[type=email]", a.email); await p.fill("input[type=password]", a.password);
  const tl = performance.now(); await p.click("button[type=submit]");
  await p.waitForURL((u) => !u.pathname.includes("login"), { timeout: 60000 }); lat.login.push(performance.now() - tl);
  // The first page after signing in is measured with the sign-in burst, not with ordinary daily work.
  { const tf = performance.now(); await p.goto(BASE + "/", { waitUntil: "load", timeout: 60000 }); lat.first.push(performance.now() - tf); }
  await pause();
  const pages = a.role === "PARTNER" ? ["/", "/monitor", "/clients", "/jobs"] : ["/", "/jobs", "/clients", "/timesheet", "/calendar"];
  for (let r = 0; r < ROUNDS; r++) {
    for (const path of pages) {
      const t = performance.now();
      try {
        const resp = await p.goto(BASE + path, { waitUntil: "load", timeout: 60000 }); const ms = performance.now() - t;
        lat.read.push(ms); (byPage[path] ??= []).push(ms);
        if (resp.status() >= 500 || BAD.test(await p.innerText("body"))) errs.push(`${a.card} read ${path} status ${resp.status()}`);
      } catch (e) { errs.push(`${a.card} read ${path} ${e.message.split("\n")[0]}`); }
      await pause();
    }
    // A timesheet entry (roles with a timesheet only)
    try {
      await p.goto(BASE + "/timesheet", { waitUntil: "load" });
      const form = p.locator("form").filter({ has: p.locator("select[name=category]") }).first();
      if (await form.count()) {
        const label = `load ${RUN} ${a.card} r${r}`;
        const cats = await form.locator("select[name=category] option").evaluateAll((o) => o.map((x) => x.value));
        const cat = cats.includes("WORK") ? "WORK" : cats.includes("INTERNAL_AI_OPS") ? "INTERNAL_AI_OPS" : cats[0];
        await form.locator("select[name=category]").selectOption(cat);
        const jobSel = form.locator("select[name=jobId]");
        if (cat === "WORK") { const opts = await jobSel.locator("option").evaluateAll((o) => o.map((x) => x.value).filter(Boolean)); if (opts.length) await jobSel.selectOption(opts[r % opts.length]); }
        await form.locator("input[name=hours]").fill("0.5"); await form.locator("input[name=note]").fill(label);
        const t = performance.now(); await form.locator("button[type=submit]").click();
        let seen = false;
        for (let i = 0; i < 100 && !seen; i++) { await p.waitForTimeout(300); seen = (await p.content()).includes(label); }
        if (seen) { lat.tsave.push(performance.now() - t); claims.ts++; mine.add(r); } else errs.push(`${a.card} timesheet save r${r} not visible after 30 s`);
      }
    } catch (e) { errs.push(`${a.card} timesheet ${e.message.split("\n")[0]}`); }
    await pause();
    // A note on a job (the shared job when SHARED_JOB is set, else the first job in the list that accepts notes)
    try {
      let target = SHARED_JOB ? `/jobs/${SHARED_JOB}?tab=progress` : null;
      if (!target) { await p.goto(BASE + "/jobs", { waitUntil: "load" }); const href = await p.locator('a[href*="drawer="]').first().getAttribute("href").catch(() => null); if (href) { await p.goto(BASE + href, { waitUntil: "load" }); const jl = await p.locator('a[href^="/jobs/"]').filter({ hasText: "Audit job" }).first().getAttribute("href").catch(() => null); if (jl) target = jl.split("#")[0] + "?tab=progress"; } }
      if (target) {
        const resp = await p.goto(BASE + target, { waitUntil: "load" }); const ta = p.locator("#notes textarea[name=body]").first();
        if (resp.status() < 400 && (await ta.count())) {
          const text = `load note ${RUN} ${a.card} r${r}`; await ta.fill(text); const t = performance.now();
          await p.locator("#notes button[type=submit]").first().click();
          let seen = false; for (let i = 0; i < 100 && !seen; i++) { await p.waitForTimeout(300); seen = (await p.locator("#notes").innerText()).includes(text); }
          if (seen) { lat.nsave.push(performance.now() - t); claims.note++; } else errs.push(`${a.card} note save r${r} not visible after 30 s`);
        }
      }
    } catch (e) { errs.push(`${a.card} note ${e.message.split("\n")[0]}`); }
    await pause();
  }
  // Read back: every save this user made must still be on the page after a fresh load.
  await p.goto(BASE + "/timesheet", { waitUntil: "load" }); const body = await p.content();
  let missing = 0; for (let r = 0; r < ROUNDS; r++) if (mine.has(r) && !body.includes(`load ${RUN} ${a.card} r${r}`) && (await p.locator("select[name=category]").count())) missing++;
  if (missing) errs.push(`${a.card} ${missing} timesheet entries missing on a fresh load (lost saves)`);
  await ctx.close();
}

const stat = (arr) => { const a = [...arr].sort((x, y) => x - y); const g = (q) => Math.round(a[Math.min(a.length - 1, Math.floor(a.length * q))] ?? 0); return `n=${a.length} median ${g(0.5)} ms, p95 ${g(0.95)} ms, max ${g(1)} ms`; };
(async () => {
  const browser = await chromium.launch(); const t0 = Date.now();
  console.log(`Starting ${accounts.length} users on ${BASE}, ${ROUNDS} rounds, run id ${RUN}`);
  await Promise.all(accounts.map((a) => user(browser, a).catch((e) => errs.push(`${a.card} ${e.message.split("\n")[0]}`))));
  await browser.close();
  console.log(`\nFinished in ${Math.round((Date.now() - t0) / 1000)} s`);
  console.log("\nSIGN-IN BURST (all ten at the same moment; kept apart from daily work)");
  console.log("  Sign-in click to page :", stat(lat.login));
  console.log("  First Home page after :", stat(lat.first));
  console.log("  No approved target for a simultaneous sign-in burst yet. Compare with your own comfort, for example 5 s.");
  console.log("\nORDINARY DAILY WORK (after everyone is signed in)");
  console.log("Page reads        :", stat(lat.read)); for (const [k, v] of Object.entries(byPage)) console.log("   " + k.padEnd(11), stat(v));
  console.log("Timesheet saves   :", stat(lat.tsave), `(${claims.ts} saved and seen)`);
  console.log("Job note saves    :", stat(lat.nsave), `(${claims.note} saved and seen)`);
  console.log("Targets           : reads p95 <= 2000 ms, saves p95 <= 3000 ms, no errors, no lost saves");
  console.log("Errors            :", errs.length, errs.slice(0, 10));
  console.log(errs.length === 0 && lat.read.length ? "RESULT: PASS (check the p95 figures against the targets above)" : "RESULT: LOOK AT THE ERRORS ABOVE");
})();
