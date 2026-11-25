# Jabeda

**The journal of every job you applied to.**

Jabeda is a Chrome extension that keeps track of your job applications for you. It saves a job when you apply, then reads your Gmail to keep each application's status up to date in a Google Sheet. No forms, no copy-pasting.

> *Jabeda* (জাবেদা) is the Bengali word for the accounting journal where every entry is recorded.

## Why build my own?

Job trackers already exist, but the useful parts (automatic tracking, email updates) are usually behind a paid plan. I wanted the same thing for free, with my data in my own Google Sheet, so I built it.

## Features

- **Saves jobs when you apply** on LinkedIn, company career pages, YC Work at a Startup and Alignerr.
- **Gmail sync** moves each job through `applied → interview → offer / rejected`, and marks it `ghosted` after 21 days with no reply.
- **Cold emails count too:** applications you send yourself by email are saved with the `cold_email` channel.
- **Google Sheet as the database:** your data stays in your own Google Drive. You can view and edit it anywhere, including on your phone.
- **Styled Sheet:** status and work mode (remote / hybrid / on-site) dropdowns with colours.
- **Side panel** to save a job by hand, sync Gmail, and see recent job emails.

## How it works

1. A content script detects job pages and the "application submitted" moment, then sends the job to the background worker.
2. The background worker adds the job to your Sheet, or updates the matching row.
3. Gmail sync reads job-related emails, works out the status and company from the subject and text, and updates the Sheet. Emails that can't be matched yet are retried for 14 days.

## Tech stack

- [WXT](https://wxt.dev) (Chrome extension framework, Manifest V3)
- TypeScript
- Gmail API, Google Sheets API, Google Drive API
- `chrome.identity` for Google sign-in

## Getting started

**Requirements:** Node.js, pnpm, Chrome, and a Google Cloud project.

1. **Install dependencies**
   ```bash
   pnpm install
   ```
2. **Set up Google sign-in**
   - In Google Cloud Console, enable the **Gmail**, **Google Sheets** and **Google Drive** APIs.
   - Create an OAuth client of type **Chrome extension**, using your extension's ID.
   - Add the client ID to the extension's manifest config.
3. **Run in development**
   ```bash
   pnpm dev
   ```
4. **Or build and load it in Chrome**
   ```bash
   pnpm build
   ```
   Go to `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select `.output/chrome-mv3`.

## Sheet columns

`id, company, role, link, location, source, channel, status, dateSaved, dateApplied, lastEmailDate, notes, workMode`

Jabeda writes by column position, so don't reorder these columns.

## Privacy

- Gmail is read-only: Jabeda never sends, deletes or changes emails.
- Your data goes only to your own Google Sheet. There's no Jabeda server.

## Roadmap

- Cloud sync with Google Apps Script, so Gmail updates happen even when your laptop is off
- More job sites
- A stats view: applications per week, response rate
