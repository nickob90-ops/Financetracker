# Finance Tracker — private spending, budget & debt tracker

A small app that installs on an Android phone from Chrome. No app store, no account, no server.
**All your data stays on your phone.** The code on GitHub has no personal information in it.

## What it does

- **Quick add**: tap **+**, type the amount, pick a category and the account, then Save. It tells you how much is left in that budget.
  Long-press the home-screen icon for an "Add spend" shortcut.
- **Accounts**: your current account, joint account, savings, investments and cash, each with a running balance and a net-worth total.
  Each statement import keeps the balance right. You can also tap **Update balance** and type what your banking app says.
- **"Will we run low?" forecast**: day-by-day balance for the next 60 days, built from your bills, expected income, planned moves, debt payments and typical weekly spending.
  It warns you if an account could drop below the safety level you set.
- **Bills**: water, energy, council tax, insurance, broadband and so on, with how often each is paid, which account it comes from, what's due in the next 30 days and renewal reminders.
  Importing a statement spots regular payments and offers to add them.
- **Income plan**: e.g. Child Benefit → Kids savings, or £300 of salary → joint account.
  When the money arrives it asks you to confirm you've moved it and records the move, so every pound is accounted for.
- **Budget** (⚙ menu): a monthly limit per category, and the month can start on payday. It shows income minus budgets, debt payments and savings moves.
- **Debts**: balance, APR, minimum payment and 0% promo periods. It shows your debt-free date, the interest still to pay, highest-interest-first or smallest-balance-first plans, and what paying a bit more would save.
  Log monthly statements to track the interest each debt costs.
- **Import statements**: CSV exports from Monzo, Starling, Barclays, Lloyds/Halifax, NatWest, HSBC, Santander, Nationwide, Amex, Barclaycard and others.
  It sorts transactions into categories, skips duplicates and things you already added by hand, flags interest and fees, and learns from your corrections.
- **Backup / restore** to a JSON file (keep a copy in Google Drive).

### Joint account tip
The data lives on one phone. Whoever looks after the money can import the joint account's statement each week or month.
To share with a partner, send them a backup file and they restore it on their phone (it's a copy, not live syncing).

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
