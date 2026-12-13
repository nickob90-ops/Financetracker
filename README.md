# Finance Tracker — private spending, budget & debt tracker

A small app that installs on an Android phone from Chrome. No app store, no account, no server.
**All your data stays on your phone.** The code on GitHub has no personal information in it.

## What it does

- **Quick add**: tap **+**, type the amount, tap a category, Save. It tells you how much is left in that budget.
  Long-press the home-screen icon for an "Add spend" shortcut.
- **Budget**: set your monthly take-home pay and a limit per category. The month can start on your payday.
  Home shows what's left and roughly how much you can spend per day.
- **Debts**: enter each card or loan's balance, APR, minimum payment and what you actually pay. 0% promo periods are supported.
  - Debt-free date, total interest still to pay, and a chart of the projected balance
  - "Highest interest first" (cheapest) or "smallest balance first" (quick wins)
  - A "what if I paid £25/£50/£100/£200 more?" table
  - Record payments and log monthly statements (closing balance plus interest charged) to keep a history of what each debt costs you
- **Import statements**: CSV exports from Monzo, Starling, Barclays, Lloyds/Halifax, NatWest, HSBC, Santander, Nationwide, Amex, Barclaycard and others.
  - Transactions are sorted into categories automatically, and anything already imported is skipped
  - Interest and fees are flagged
  - When you change a category it remembers that choice for next time
- **Backup / restore** to a JSON file (keep a copy in Google Drive).

## Put it online for free (GitHub Pages) — about 10 minutes

1. Create a free account at <https://github.com>. A personal or hobby email is fine.
2. Click **+ → New repository**. Name it `Financetracker`, choose **Public**, tick **Add a README file**, then click **Create repository**.
   (Pages is free for public repos. Only the app code is public; your numbers never leave your phone.)
3. On the new repo page click **uploading an existing file**. Drag in **everything inside this folder**:
   all 9 files. Click **Commit changes**.
4. Go to **Settings → Pages**. Under "Branch" choose `main` and `/ (root)`, then **Save**.
5. Wait a minute or two. Your app is at `https://YOUR-USERNAME.github.io/Financetracker/` (the capital F matters).

## Install it on your Android phone

1. Open that link in **Chrome** on the phone.
2. Tap **⋮ → Add to Home screen → Install** (or "Install app").
3. It now opens full-screen from your home screen like any other app, and works offline.

## Important: backups

Your data is stored inside Chrome on your phone. Uninstalling the app, clearing Chrome's site data or changing phones will lose it.
Use **More → Save backup** every few weeks and keep the file in Google Drive. **Restore backup** loads it on a new phone.

## Updating the app later

Upload the changed files to the repo again. The app picks up the new version the next time it's opened, or the time after.
Your data isn't affected.
