# Finance Tracker — private spending, budget & debt tracker

A small app that installs on an Android phone from Chrome. No app store, no account, no server.
**All your data stays on your phone.** The code on GitHub has no personal information in it.

## What it does

Four tabs and a big **+** in the middle:

- **Home**: one number up top, **safe to spend until payday**. That's what's left in your everyday accounts once the bills, debt payments and savings moves due before payday have gone out, minus a small safety buffer. Tap "How is this worked out?" to see every item.
  Below it: a short **Needs you** list (money to move, an account that could run low and why, insurance renewals, regular payments found in your statements), your accounts, the next 7 days, debts and recent spending.
- **+ (quick add)**: type the amount on the keypad, tap one of your usual places (e.g. Greggs) or a category, then Add. Long-press the home-screen icon for an "Add spend" shortcut.
- **Activity**: add statements, where your money went this month (tap a category to filter), the last 6 months and every transaction.
- **Plan**: a typical month (money in, bills, debt payments, savings, what's left), your income and where it goes (e.g. Child Benefit → Kids savings), bills and regular moves between accounts, and spending limits.
- **Money**: what you have and what you owe, each account (with a 60-day "will we run low?" forecast), and your cards and loans with your debt-free date and payoff plan.
- **Paying off debts** (Money → your debts total): your debt-free date and countdown, how much you've paid off so far, exactly what to pay on each debt this month (ticks itself off when payments show up), the order they'll clear in, a slider and one-off payment box to see how much sooner extra money gets you there, a "pick a finish line" table, ideas for where extra money could come from (from your own spending), ways to cut the interest (0% balance transfers, promo deals ending, a consolidation loan calculator), a minimums-only comparison, milestones, and free debt charities. All figures are estimates.

**Adding statements** (PDF or CSV, several at once): it works out which account each one belongs to (you confirm the first time), sorts the spending, skips duplicates, sets the balance and logs card interest.
Afterwards it shows what it **found**: salary, Child Benefit, bills and regular transfers. Tick the right ones and they go into your plan.
Made a mistake? **⚙ Settings → Statements you've added → Undo** removes that statement's transactions so you can add it again.
PDFs are read on the phone itself; nothing is uploaded. Scanned (photo) statements can't be read; use the bank's CSV download for those.

**Getting set up:** Home shows a checklist (add statements, joint account, cards, check what was found, today's balances, paper bills, money set aside) that ticks itself off. Hide it with "Hide this list"; bring it back from Settings.

**Sharing into the app:** once installed, Finance Tracker ("Finances") appears in Android's Share menu. Share a statement, bill PDF, CSV or photo from a banking app, Downloads or email and it goes straight in.

**Joint and shared accounts:** a joint account is marked as shared (change it under Money → the account → Edit account). Its bills, income and low-balance warnings are tracked, but its balance and spending aren't counted as your money: not in "You have", "safe to spend", your budgets or your typical month. Plan shows a separate typical month for it, so you can see whether what's paid in covers its bills. Activity has a switch for My money / the shared account / Both.

**Pots (money set aside):** open an account and tap "Set money aside" to keep track of money in it that belongs to something or someone, e.g. a child's money. A pot can top itself up from an income such as Child Benefit, and a transaction can be marked as "Paid from" the pot. Money in pots is taken off what's free to use, and you're warned before bills would eat into it.

**Uploading bills** (Plan → Bills → 📄 Upload a bill): energy, water, council tax, broadband, phone, home and car insurance, as a PDF or a photo of a paper bill. It reads who it's from, what you pay and when, the estimated yearly cost, whether your account is in credit or debit, and the renewal or price-fix end date. Council tax and water plans paid over 10 months are understood, so nothing is expected in the months off. Photos and scanned PDFs are read on the phone with built-in text recognition (the `ocr` folder; a one-off download of about 7 MB the first time). Always check what was read from a photo before saving.

**Passcode** (⚙ Settings): a 4–8 digit passcode. Your data and backups are then encrypted. It locks itself after a few minutes in the background.
**If you forget the passcode the data can't be recovered** (not even by me), so keep a backup and remember the code.

**Backup / restore** (⚙ Settings) to a file. Keep a copy in Google Drive.

### Joint account tip
The data lives on one phone. Whoever looks after the money can import the joint account's statement each week or month.
To share with a partner, send them a backup file and they restore it on their phone (it's a copy, not live syncing).

## Cards with several balances

A card can hold several balances, e.g. 0% deals that end on different dates. Edit the debt and open **Several balances on this card** to add each one (balance, rate, end date). Anything left over is at the card's standard rate. The payoff plan applies payments the way UK lenders do (highest rate first, then the deal that ends soonest), warns you before each deal ends, and assumes minimum payments rise to at least the interest plus 1% when a deal ends. If you've entered one card as several debts, the app offers to merge them. A **statement day** makes deal-end warnings exact for lenders that keep a deal running until the next statement, and the **last 4 digits** let card statements find the right card.

## Logging payments from your bank's notifications

- **Screenshot:** screenshot a payment notification and share it to Finances, or tap ＋ → details → 📸. The amount and shop are read on the phone and quick add opens filled in. A screenshot with several notifications gives you a list to tick.
- **Automatic (no screenshot):** install the free **MacroDroid** app and allow it to read notifications. Add a macro: trigger *Notification received* from your bank's app with text containing £; action *Open website / URL* with this app's address followed by `#pay=[notification]` (Settings → "Log payments from Nationwide's notifications" has a button that copies the address). When a payment notification arrives, Finances opens with it filled in; tap Add. The text after `#` is never sent to any website.

## Adding from a backup

**Settings → Add from a backup** adds accounts, debts, bills and income from a backup file without touching anything already on the phone, and skips anything that's already there. **Restore backup** still replaces everything.

## Put it online for free (GitHub Pages) — about 10 minutes

1. Create a free account at <https://github.com>. A personal or hobby email is fine.
2. Click **+ → New repository**. Name it `Financetracker`, choose **Public**, tick **Add a README file**, then click **Create repository**.
   (Pages is free for public repos. Only the app code is public; your numbers never leave your phone.)
3. On the new repo page click **uploading an existing file**. Drag in **everything inside this folder**:
   all the files. Click **Commit changes**.
4. Go to **Settings → Pages**. Under "Branch" choose `main` and `/ (root)`, then **Save**.
5. Wait a minute or two. Your app is at `https://YOUR-USERNAME.github.io/Financetracker/` (the capital F matters).

## Day to day

- **Safe to spend until payday** is what's left after every bill, card and loan payment and savings move due before your next pay. Under it, **Today** shows a daily allowance, kept within your spending limits.
- **Can I afford it?** Type a price and see what it does to your limits, today's allowance and safe-to-spend, and how much interest it would save if it went on your debts instead. Skip it and the app keeps a tally of what you've kept.
- **How you're doing** compares this month with the same point last month (for example, "Eating out: £30 (42%) less than at this point last month") and counts no-spend days.
- **Plan** shows the year ahead month by month, big yearly bills to save up for, and the next five years: debts falling, then the same money building savings.

## The Android app (optional) — logs Nationwide payments by itself

The `android/` folder builds a small Android app (APK) that shows this same web app and adds one thing a web page can't do: it reads **Nationwide's payment notifications** in the background, silently, and keeps them for the app. Next time you open Finances they're under **Needs you → payments to check**. No MacroDroid needed.

- It only keeps notifications from the Nationwide app that mention £. Everything else is ignored, and nothing leaves the phone.
- Nationwide's notifications can be set to **Silent** (Settings → Apps → Nationwide → Notifications → Sound and vibration off) and it still works. Only turning notifications off completely stops it.
- Install: download `finances.apk`, open it, and allow installing from that app when Android asks. Then **Settings → Nationwide payment notifications → Turn on notification access**.
- Its data is kept separately from Chrome: **save a backup in the Chrome version first**, then **Settings → Restore backup** in the app.
- The screens still come from the GitHub Pages site, so updates arrive the same way. Only changes to the notification part need a new APK.
- Build: `android/build.sh` (needs a JDK and the Android SDK's platform 35 and build-tools 35). Keep the signing key safe and **out of this repo**: Android only accepts updates signed with the same key.

## Install it on your Android phone

1. Open that link in **Chrome** on the phone.
2. Tap **⋮ → Add to Home screen → Install** (or "Install app").
3. It now opens full-screen from your home screen like any other app, and works offline.

## Important: backups

Your data is stored inside Chrome on your phone. Uninstalling the app, clearing Chrome's site data or changing phones will lose it.
Use **⚙ Settings → Save backup** every few weeks and keep the file in Google Drive. **Restore backup** loads it on a new phone.

## Updating the app later

Upload the changed files to the repo again. The app picks up the new version the next time it's opened, or the time after.
Your data isn't affected.
