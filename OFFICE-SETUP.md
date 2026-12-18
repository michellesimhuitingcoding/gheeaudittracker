# Running the tracker on the office computer

## Every day: start the app

1. Open PowerShell.
2. Run `cd $HOME\gheeaudittracker`
3. Run `npm start`
4. Wait for `✓ Ready`, then leave the window open. Closing it stops the app.

## Updating the app

1. In the window running the app, press `Ctrl+C` to stop it.
2. Open PowerShell and run these one at a time:

```
cd $HOME\gheeaudittracker
git pull
npm ci
npx prisma migrate deploy
npm run build
npm start
```

`npm ci` also regenerates the database client. If the build stops with an upgrade
recommendation, choose **Skip** and run `npm run build` again. If any other step shows an
error, stop there and ask for help.

## Daily checks

While the app is running it does these by itself, when it starts and once each day:

- deactivates staff whose last day has passed, so they can no longer log in
- raises an alert for a job with no update for 7 days (Manager) or 21 days (Partner)
- backs up the database (see below)

There is nothing to set up in Windows.

## Backups

While the app is running it saves a copy of the whole database once a day into
`$HOME\gheeaudittracker\backups` and keeps the newest 30. The Master Admin can see them,
or make one straight away, on the **Backup** page.

**A backup on the same disk is lost if that disk fails.** Either copy the newest file to a
USB drive every week, or make the app write to another drive: add a line such as
`BACKUP_DIR=E:\ghee-backups` to the `.env` file and restart the app. The files hold client
details and password records, so keep them somewhere only you can open.

If the Backup page says no backup could be made, the app could not find PostgreSQL's
`pg_dump`. Add its full path to `.env`, for example
`PG_DUMP_PATH=C:\Program Files\PostgreSQL\18\bin\pg_dump.exe`, and restart.

### Restoring a backup

The Master Admin can also test and restore a backup from the app's **Backup** page. See `SERVER-SETUP.md`.

This loads a backup into a **new** database, so the current one is left as it is. Change
`18` to your PostgreSQL version and the file name to the backup you want:

```
cd $HOME\gheeaudittracker
& "C:\Program Files\PostgreSQL\18\bin\createdb.exe" -U postgres ghee_restored
& "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" -U postgres -d ghee_restored --no-owner backups\ghee-2026-12-17-090000.dump
```

Then stop the app, open `.env`, change the database name at the end of `DATABASE_URL` to
`ghee_restored`, and run `npm start`. To go back, change the name again. If the database
user in `DATABASE_URL` is not `postgres`, ask for help before starting the app.

For a Windows server, see `SERVER-SETUP.md`.

## Logging in

- **On the office computer:** http://localhost:3000/login
- **On staff computers (office Wi-Fi):** http://192.168.0.135:3000/login

Log in with the master admin email and the password you set (12 or more characters).
If it says the email or password is wrong, run the `create-master-admin` account script.
If that says the account "already exists", run the reset script instead.

## Forgot password

Staff click **Forgot password?** on the login page and enter their email. This asks
the Master Admin for help: a red number appears on the Master Admin's bell, and the
request is listed under **Notifications → Action Required**.

To help them, the Master Admin clicks the request (it opens that person's staff page),
sets a **temporary password** under "Password", and tells the staff member. When they
log in with it, they must choose their own password before they can use the app.

Anyone can change their own password any time with **Change password** on the home page.

## If a Master Admin is locked out

Any Master Admin can reset another Master Admin's password on the Staff page. If no
Master Admin can log in, run this on the office computer (with your Master Admin email):

```
cd $HOME\gheeaudittracker
npm run reset-master-admin-password -- your-email@example.com
```

It prints a temporary password **once**. Log in with it and you'll be asked to choose
your own password straight away. It only works for active Master Admins.

## If staff see "refused to connect"

Windows Firewall is blocking them. While you're on the office Wi-Fi, open PowerShell
**as Administrator** on the office computer and run:

```
New-NetFirewallRule -DisplayName "Ghee Audit Tracker" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private,Domain
Get-NetConnectionProfile | Set-NetConnectionProfile -NetworkCategory Private
```

Then ask staff to try again. You only need to do this once.

If the office computer's address ever changes from `192.168.0.135`, run `ipconfig`
and use the new "IPv4 Address" in the staff link.

## Harmless warning

A warning about an extra `package-lock.json` doesn't break anything. To remove it,
run this once: `del C:\Users\OWNER\package-lock.json`
