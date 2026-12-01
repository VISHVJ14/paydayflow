# PaydayFlow Setup & Free Deployment Guide

PaydayFlow is a **100% free-to-host, zero-shared-database** iOS Progressive Web App (PWA). Every user signs in with their own Google account and stores all financial data exclusively inside their own Google Drive & Google Sheet.

---

## 1. Paste Your Google OAuth Client ID

1. Open [Google Cloud Console → APIs & Services → Credentials](https://console.cloud.google.com/apis/credentials).
2. Create (or open) an **OAuth 2.0 Client ID** of type **Web application**.
3. Ensure these Google APIs are enabled in your Google Cloud project:
   - **Google Drive API**
   - **Google Sheets API**
   - **Apps Script API**
4. Under **Authorized JavaScript origins**, add:
   - `http://localhost:3000` (for local testing)
   - Your production Vercel/Cloudflare URL (e.g. `https://paydayflow.vercel.app`)
5. Open `.env.local` in the project root and paste your Client ID into `NEXT_PUBLIC_GOOGLE_CLIENT_ID`:
   ```env
   NEXT_PUBLIC_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
   ```
   *(The starter template Sheet ID and pre-configured Apple Shortcut links are already pre-populated in `.env.local` and `.env.example`.)*

---

## 2. Test Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

- Click **Continue with Google** to run the 5-step onboarding wizard and auto-provision your personal Google Sheet + Apps Script Web App.
- Or click **Explore Interactive UI Demo** to inspect the Bento Tile UI locally right away.

### Run Automated Verification
```bash
npm test
npm run typecheck
npm run build
```

---

## 3. Deploy Free to Vercel

1. Push this repository to GitHub (`.env.local` is gitignored).
2. Import the repository at [vercel.com/new](https://vercel.com/new) (Hobby tier is 100% free).
3. In Vercel **Project Settings → Environment Variables**, add the 4 variables from `.env.example`:
   - `NEXT_PUBLIC_GOOGLE_CLIENT_ID`
   - `NEXT_PUBLIC_STARTER_TEMPLATE_SHEET_ID` (`1nHlvMhPywNiC767yEZy8WD-4e3LhMvNSWiYZccJAewg`)
   - `NEXT_PUBLIC_SHORTCUT_MANUAL_URL`
   - `NEXT_PUBLIC_SHORTCUT_SMS_URL`
4. Deploy, copy your live `https://<your-app>.vercel.app` URL, and add it to **Authorized JavaScript origins** in Google Cloud Console.
5. On iPhone, open the deployed URL in **Safari → Share → Add to Home Screen** to install PaydayFlow as a full-screen standalone iOS app.
