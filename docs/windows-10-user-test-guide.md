# Ten people at once: test on a Windows computer

Fictional trial data only. Nothing here touches live data. Rollover stays off.

## 1. What you need
- A Windows PC (the temporary server) with **Node.js 22**, **PostgreSQL** and this project folder.
- The private accounts file `PRIVATE-trial-accounts.csv` (kept outside the project folder; never email or commit it).
- Your Windows PC and a second device (phone or laptop) on the same Wi-Fi or cable network.

## 2. Make the trial database (once)
Open **PowerShell** in the project folder. Use a database called `ghee_trial`. Its name must not contain "prod" or "live".

| Step | Command |
|---|---|
| Create the empty database | `psql -U postgres -c "create database ghee_trial"` |
| Build the tables | `$env:DATABASE_URL="postgresql://postgres:PASSWORD@localhost:5432/ghee_trial"; npx prisma migrate deploy` |
| Add the fictional firm | `$env:SEED_DATABASE_URL=$env:DATABASE_URL; $env:SEED_EXTRA="0"; npx vitest run --config vitest.seed.config.ts` |
| Add the checklist records | `$env:FIXTURE_MAP_FILE="C:\ghee-private\fixture-map.csv"; npx vitest run --config vitest.pilot.config.ts scripts/pilot-fixtures.seed.ts` |
| Make the logins (new random passwords) | `$env:PILOT_PASSWORD_FILE="C:\ghee-private\accounts.csv"; npx vitest run --config vitest.pilot.config.ts scripts/pilot-accounts.seed.ts` |

Replace `PASSWORD` with your PostgreSQL password. The last step writes the password file. Keep it private. To start again, drop the database and repeat.

## 3. Start the app so other devices can reach it
1. `npm run build`
2. `$env:NEXTAUTH_SECRET="any-long-random-text"; $env:NEXTAUTH_URL="http://YOUR-PC-IP:3000"; npx next start -H 0.0.0.0 -p 3000`
3. Find your IP: `ipconfig` (look for IPv4, for example 192.168.1.20).
4. Allow the port once, in an **Administrator** PowerShell: `New-NetFirewallRule -DisplayName "Ghee trial 3000" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow`
5. On the second device, open `http://YOUR-PC-IP:3000`. Sign in as `trial.master@walk.test` (password in the file). **This is the "other device" check.**
6. Master Admin: open **Pilot Feedback Centre** and switch pilot mode on if you want staff to give feedback.

## 4. Install the test tool (outside the app)
The app gets no new dependency. The test tool lives in its own folder.
1. `mkdir C:\ghee-loadtest; cd C:\ghee-loadtest; npm init -y; npm install playwright; npx playwright install chromium`

Approved by Michelle on 22/12/2026. It stays outside the app, so the app's own dependencies do not change.

## 5. Run ten people at once
Open a second PowerShell (leave the app running):

```
cd C:\ghee-loadtest
$env:BASE="http://localhost:3000"
$env:ACCOUNTS_CSV="C:\ghee-private\accounts.csv"
$env:ROUNDS="4"
$env:NODE_PATH="C:\ghee-loadtest\node_modules"
node C:\path\to\project\scripts\load\mixed-10-users.cjs
```

- One round is about 1 minute. Four rounds is about 4 to 5 minutes.
- Each of the ten T01 to T10 accounts reads pages, saves timesheet entries (roles that have a timesheet) and saves job notes.
- To make everybody write to **one job at once**, set `$env:SHARED_JOB` to a job id first.

## 6. Read the result
| Line | Pass when |
|---|---|
| Sign-in burst (first block) | Reported on its own. No approved target yet. About 4 s was seen in the container |
| Page reads (daily work) | p95 is 2000 ms or less |
| Timesheet saves / Job note saves | p95 is 3000 ms or less, and "saved and seen" equals what was tried |
| Errors | 0 |
| Last line | `RESULT: PASS` |

Then run `scripts\load\integrity-check.sql` in pgAdmin or psql on `ghee_trial`. Both duplicate queries must return no rows, and both rollover counts must be 0.

## 7. What to expect
- **First page after sign-in can take 3 seconds** when all ten sign in in the same second. Each sign-in needs about 0.35 s of the server's single processor core. It is not the Home page itself. Home alone takes about 0.1 s.
- Home and other pages are quick once everyone is signed in.
- If you need faster sign-in bursts, tell Claude. The options are three server processes (no code change) or a faster password library (a new dependency that needs your approval).

## 8. Stop and tidy
- Press `Ctrl+C` in the app window.
- Delete the firewall rule: `Remove-NetFirewallRule -DisplayName "Ghee trial 3000"`
- Keep the accounts file private. Drop `ghee_trial` when the trial ends.

## Problems
| Symptom | Fix |
|---|---|
| Second device cannot open the page | Check the firewall rule and that both devices are on the same network |
| "No T01 to T10 rows found" | Wrong accounts file. Use the file from step 2 |
| Sign-in fails | The database was rebuilt after the file was made. Make the logins again |
| Many errors | Stop. Send Claude the printed list |
