# Installing Ghee Space on the office Windows server

Staff open the app in their browser over the office Wi-Fi. Nothing goes on the internet.
Do this once, on the server, logged in as an administrator. It takes about an hour.

In the commands below, `192.168.0.10` stands for **the server's own address** and
`D:\ghee-backups` for your backup folder. Change both to yours.

**Keep the app and its backups out of the shared folders.** The database holds client TINs,
payment status and password records.

## 1. Before you start

1. Give the server a **fixed IP address** (ask whoever looks after the router). `ipconfig`
   shows the current one under "IPv4 Address".
2. Install, with the normal Windows installers:
   - **Node.js 22** (LTS) from nodejs.org
   - **Git** from git-scm.com
   - **PostgreSQL 18** from postgresql.org. Choose a password for the `postgres` user and
     write it down somewhere safe.

## 2. Create the database

Open PowerShell **as Administrator**. This opens the database prompt (it asks for the
`postgres` password):

```
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres
```

At the `postgres=#` prompt, type these, choosing a long password of letters and numbers
only for the app:

```
CREATE ROLE ghee LOGIN CREATEDB PASSWORD 'choose-a-long-password';
CREATE DATABASE ghee OWNER ghee;
\q
```

## 3. Get the app

```
git clone https://github.com/michellesimhuitingcoding/gheeaudittracker.git C:\ghee
cd C:\ghee
npm ci
```

## 4. Settings file

```
notepad C:\ghee\.env
```

Put these lines in it and save. `NEXTAUTH_SECRET` is any long random text; the command
under the block makes one.

```
DATABASE_URL=postgresql://ghee:choose-a-long-password@localhost:5432/ghee
NEXTAUTH_URL=http://192.168.0.10:3000
NEXTAUTH_SECRET=paste-the-random-text-here
BACKUP_DIR=D:\ghee-backups
```

```
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

## 5. Your data

Do **one** of these.

### A. Move the data from the office PC

On the office PC: log in as Master Admin, open **Backup**, press **Back up now**, then
**stop the app** so nothing more is entered. Copy the newest file from
`gheeaudittracker\backups` to the server with a USB drive (not through a shared folder).

On the server (change the file name):

```
& "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" -h localhost -U ghee -d ghee --no-owner C:\Temp\ghee-2026-12-17-090000.dump
cd C:\ghee
npx prisma migrate deploy
```

Your logins and passwords come across. Delete the copy in `C:\Temp` and on the USB drive
afterwards, and do not use the office PC's copy of the app again.

### B. Start empty

```
cd C:\ghee
npx prisma migrate deploy
$env:MASTER_ADMIN_STAFF_ID = Read-Host "Staff ID"
$env:MASTER_ADMIN_NAME = Read-Host "Name"
$env:MASTER_ADMIN_EMAIL = Read-Host "Email"
$env:MASTER_ADMIN_PASSWORD = Read-Host "Password (8 characters or more)"
npm run create-master-admin
```

Close that PowerShell window afterwards so the password is not left in it.

## 6. Build and try it

```
cd C:\ghee
npm run build
npm start
```

If the build stops with an upgrade recommendation, choose **Skip** and run
`npm run build` again. Open http://192.168.0.10:3000/login on a staff computer. When it
works, press `Ctrl+C` to stop it.

## 7. Start by itself

The app runs as **Local Service**, a Windows account with very few rights. In PowerShell
as Administrator:

```
New-Item -ItemType Directory -Force C:\ghee\logs, D:\ghee-backups
Set-Content C:\ghee\start-server.cmd -Encoding ascii -Value '@echo off','cd /d C:\ghee','"C:\Program Files\nodejs\node.exe" node_modules\next\dist\bin\next start >> logs\app.log 2>&1'
icacls C:\ghee /inheritance:r /grant:r "Administrators:(OI)(CI)F" "SYSTEM:(OI)(CI)F" "LOCAL SERVICE:(OI)(CI)M"
icacls D:\ghee-backups /inheritance:r /grant:r "Administrators:(OI)(CI)F" "SYSTEM:(OI)(CI)F" "LOCAL SERVICE:(OI)(CI)M"
$action = New-ScheduledTaskAction -Execute "C:\ghee\start-server.cmd"
$trigger = New-ScheduledTaskTrigger -AtStartup
$who = New-ScheduledTaskPrincipal -UserId "NT AUTHORITY\LOCAL SERVICE" -LogonType ServiceAccount
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit 0 -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName "Ghee Space" -Action $action -Trigger $trigger -Principal $who -Settings $settings
Start-ScheduledTask -TaskName "Ghee Space"
```

The two `icacls` lines mean only administrators and the app can open the app folder and the
backups. Restart the server once and check the staff link still opens.

## 8. Firewall

Allow the office network only:

```
New-NetFirewallRule -DisplayName "Ghee Space" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private,Domain -RemoteAddress LocalSubnet
```

Keep guests on a separate Wi-Fi. The connection inside the office is not encrypted.

## 9. Backups

The app writes a copy of the database to `D:\ghee-backups` once a day. **Include that folder
in the server's daily backup.** Copying PostgreSQL's own running files may not restore.

### Restoring from the Backup page

The Master Admin opens **Backup** and, beside any backup, presses **Test restore**. This loads the
backup into a spare database, shows what it holds (staff, clients, jobs, audit entries), and
throws the spare away. Nothing live changes. For this the database user needs `CREATEDB`; if
the server was set up earlier, run once in `psql`: `ALTER ROLE ghee CREATEDB;`

**Restore this backup** puts the backup back over the live data. It asks you to type
`RESTORE` and the backup's date, saves the current data first, and does the restore as one step,
so a failure changes nothing. Only a backup made by the same version of the app can be restored.
Anything entered after the backup's date is removed from the app but kept in the safety copy.
Restart Ghee Space afterwards. Try **Test restore** on the server once before you rely on it.

## Windows pop-ups for notifications

A notification can pop up at the corner of the screen even while someone works in another program. The app must stay open
in a browser tab (minimised is fine), and each person clicks **Turn on pop-ups** beside the bell once, then **Allow**.

The button appears only on an address the browser trusts. The office address starts with `http`, so on **each staff computer**:

1. In Edge open `edge://flags/#unsafely-treat-insecure-origin-as-secure` (in Chrome, `chrome://flags/...` the same).
2. In the box type the app's address exactly, for example `http://192.168.0.10:3000`, set it to **Enabled** and restart the browser.
3. Open the app, click **Turn on pop-ups**, then **Allow**.

This tells that browser to treat this one address as secure. Enter only the office server's address. The other way is to put
`https` on the server, which needs a certificate set up on it and on the staff computers. In Windows, Settings > System >
Notifications must have notifications on for the browser, and Focus assist (Do not disturb) hides pop-ups while it is on.

## Updating the app

PowerShell as Administrator:

```
Stop-ScheduledTask -TaskName "Ghee Space"
cd C:\ghee
git pull
npm ci
npx prisma migrate deploy
npm run build
Start-ScheduledTask -TaskName "Ghee Space"
```

Run `npm run build` again if it stopped with the upgrade recommendation. If a step shows
any other error, do not start the app; ask for help.

## If it does not open

- Look at the end of `C:\ghee\logs\app.log`.
- `Get-ScheduledTask -TaskName "Ghee Space"` should say **Running**.
- On the server itself, try http://localhost:3000/login. If that works and staff cannot
  reach it, it is the firewall or the address.
