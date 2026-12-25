# Apartment

Apartment tracks household utility meter readings. The current stage provides Google sign-in, household access checks, meter management, and reading history.

## Run locally

From this directory, run:

```sh
npm install
cp .env.example .env.local
```

In Firebase Console, select **Apartment** (`apartment-e2c69`) and open **Project settings → General → Your apps → SDK setup and configuration → Config**. Copy the registered Web App's values into `.env.local` using the mapping below.

| Vite variable | Firebase Web App field |
| --- | --- |
| `VITE_FIREBASE_API_KEY` | `apiKey` |
| `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` |
| `VITE_FIREBASE_APP_ID` | `appId` |

The browser bundle includes these public configuration values. Keep service-account keys and Admin SDK credentials outside the frontend.

In **Authentication → Sign-in method**, verify that **Google** is enabled. If needed, enable it, select the requested project support email, and save. In **Authentication → Settings → Authorized domains**, add `localhost` if absent for local testing. When deploying to GitHub Pages, add the Pages hostname (such as `owner.github.io`) without the repository path.

Run `npm run dev` and open the localhost URL shown by Vite. Sign in, reload to confirm the session is restored, then sign out. Run `npm run lint` and `npm run build` to check the code.

[Firebase Web SDK setup](https://firebase.google.com/docs/web/setup) · [Google sign-in](https://firebase.google.com/docs/auth/web/google-signin)

## Publish the sign-in preview

1. In [GitHub Actions variables](https://github.com/shevandrin/apartment/settings/variables/actions), add the four `VITE_FIREBASE_*` entries listed above as repository variables. Use the same values as in `.env.local`.
2. In [GitHub Pages settings](https://github.com/shevandrin/apartment/settings/pages), set **Build and deployment → Source** to **GitHub Actions**.
3. In [Firebase Authentication settings](https://console.firebase.google.com/project/apartment-e2c69/authentication/settings), add `shevandrin.github.io` under **Authorized domains**.
4. Push the workflow and Vite configuration to `main`. Follow **Deploy Apartment to GitHub Pages** in the repository's Actions tab. When it succeeds, open [Apartment](https://shevandrin.github.io/apartment/) and test Google sign-in.

The preview lets each user sign in so their Firebase UID appears in **Authentication → Users**. Follow the steps below to grant household access.

## Set up Firestore access

The initial [rules](firestore.rules) allow an authenticated user to get a household document by ID when that household contains a membership document for their Firebase UID. Household collection queries and direct membership reads are denied. Members can read, create, and update meters with validated fields. Meter deletion is denied. Members can manage readings with immutable creation attribution and validated values.

1. Open **Firestore Database → Data** in the Apartment project and select `households/apartment`.
2. Have both intended members sign in to the app once. In **Authentication → Users**, verify their Google accounts and copy their Firebase UIDs.
3. As a project administrator, use **Start collection** in the `apartment` document and name the collection `members`. Add one document per intended member, using their exact Firebase UID as its document ID. If the editor asks for a field, use `role` (string) with value `member`. Membership depends on the document's existence. To revoke access, delete that UID's document.
4. In **Firestore Database → Rules**, replace the editor contents with `firestore.rules`. Run the checks below in **Rules Playground** against the draft. Once they pass, click **Publish**.

| Simulation | Document path | Authentication | Expected |
| --- | --- | --- | --- |
| Get | `/households/apartment` | Each authorized UID | Allow |
| Get | `/households/apartment` | A UID without a membership document | Deny |
| Get | `/households/apartment` | Unauthenticated | Deny |
| Create | `/households/apartment/members/{outsiderUid}` | That same unauthorized UID | Deny |
| Update | `/households/apartment` | An authorized UID | Deny |
| Get | `/households/apartment/readings/example` | An authorized UID | Deny |

For the create and update simulations, supply sample document data such as `{"role":"member"}` or `{"name":"Our apartment"}` respectively. The app currently signs users in through Firebase Authentication. These rules govern Firestore separately.

[Firestore rule conditions](https://firebase.google.com/docs/firestore/security/rules-conditions) · [Rules Playground](https://firebase.google.com/docs/firestore/security/get-started#testing_rules)

## Verify household access in the app

After publishing the rules and configuring membership, sign in and check for the household name and **Household connected**. A permission error means the administrator should check membership and the deployed rules. Use **Try again** after correcting them. Check with an authorized account and an account without membership. Sign out and ensure the household name disappears.

The access check fetches the document from the server to confirm current permissions. Connection failures show a retry option. The component discards a pending result when the account changes or signs out.

## Meter management

Meters are stored at `households/apartment/meters/{generatedId}`. Required fields are `name`, `type`, `unit`, and `active`. Optional `location` defaults to an empty string in the UI. Supported types are `electricity`, `coldWater`, `hotWater`, and `heating`. Units are kWh for electricity, m³ for water, and a configurable string for heating. Multiple meters of the same type are supported. Deactivate a meter through Edit meter.

Publish the updated `firestore.rules` in the Firebase Console before testing. In Rules Playground verify:
- Members can list meters and create/update a valid meter.
- Unauthenticated users and authenticated nonmembers cannot read or write meters.
- Invalid types, wrong units, missing required fields, extra fields, and a string instead of a boolean for `active` are rejected.
- Meter deletion and membership writes are rejected for members too.

Example create payload at `/households/apartment/meters/test-meter`:

```json
{"name":"Kitchen cold water","type":"coldWater","unit":"m³","location":"Kitchen","active":true}
```

Then test adding a meter, editing it, deactivating it, and seeing changes on another signed-in device. The UI distinguishes cached data, pending writes, and server synchronization. A save waits for server confirmation, so reconnect if it remains pending. Offline persistence and conflict handling for future readings are separate stages.

## Meter readings

Each meter shows its readings and supports adding, editing, and deleting them. Deletion requires confirmation. Inactive meters retain history and allow corrections, but new readings require an active meter. Records are stored at `households/apartment/readings/{generatedId}` and reference `meterId`.

The reading date is a Firestore Timestamp at midnight UTC for the chosen calendar date, displayed as YYYY-MM-DD. Creation and modification use server timestamps (`createdAt`, `updatedAt`) and Firebase UIDs (`createdBy`, `updatedBy`). The reading stores its unit at creation. Editing preserves the meter, unit, creator, and creation time. Both household members may correct readings. A transaction checks the original modification timestamp before editing or deleting to avoid overwriting a concurrent change.

Consumption is recalculated from readings sorted by calendar date, creation time, and document ID. On the same calendar date, creation order determines consecutive readings. A reset or replacement marker belongs to the first reading after that event, which becomes a new baseline. Consumption across the event is unavailable. Decreases without an event and changes of unit show a warning instead of a consumption number. Editing dates or deleting a record recalculates adjacent intervals. Intervals are not calendar-month totals.

At this stage, reading writes require a connection. A transaction fails offline and leaves the form available for retry. Cached read data is labeled separately. The app waits for server confirmation and keeps one generated document ID for retries of each new reading form.

Run `npm test` (Node.js 24 or newer) for date, ordering, consumption, reset, replacement, and invalid-data checks.

Before trying the UI, publish the updated `firestore.rules` in Firebase Console. The existing published meter rules do not grant reading access. Verify these cases in Rules Playground or the Emulator Suite:
- Both members may read readings. Anonymous users and nonmembers receive a denial.
- A member may create a reading for an existing active meter with that meter's unit and their own creator UID.
- Negative values, invalid kinds, extra fields, nonexistent meters, forged attribution, and altered creation timestamps are denied.
- Updates preserve meter ID, stored unit, creator UID, and creation timestamp, and set the updater UID and server modification timestamp.
- Members may delete readings, while nonmembers cannot.
- Membership writes remain denied.

Then check in the app:
1. Add a regular reading with value 100 and a second with value 125 on a later date. Expect consumption 25.
2. Edit the second value to 130. Expect consumption 30 and unchanged creator attribution.
3. Add a later reset/replacement reading with value 5. Expect a new baseline. Add a regular reading with value 8 after it and expect consumption 3.
4. Add an unmarked decrease and verify that it displays a warning.
5. Refresh, check both devices, and test the delete confirmation.
6. Open the same record for editing on two devices. Save on one device, then try saving on the other. The stale edit must be rejected.

## Dashboard

The default Dashboard displays active meters with their latest reading, reading date, and consumption over the last interval, including both interval dates. Existing reset, replacement, decrease, and unit-change handling applies. Add reading opens the same reading form used in history.

Use Meters & history to edit meters and inspect all readings, including inactive meters. Switching sections preserves an open reading form. No active meters and no readings have separate empty states.

Before committing, check a meter with at least two readings, add another reading from Dashboard, and confirm the summary updates. Switch to Meters & history to edit or delete it, then return to Dashboard and confirm the summary recalculates. Deactivate a meter and verify it is hidden on Dashboard and remains accessible in Meters & history.

## Consumption charts and monthly estimates

In Meters & history, each meter shows a Recharts bar chart of consumption between consecutive readings. Intervals retain their actual start and end dates, so bars can represent different durations. Interval data is also available as an accessible table. Missing or invalid intervals remain unavailable. Charts for different stored units are separated.

Monthly values are estimates for covered days only. The method assumes constant daily consumption over each valid interval and allocates its consumption proportionally across calendar months using UTC day boundaries. For example, an interval from January 20 to February 10 covers 12 January days and 9 February days. No values are extrapolated outside the recorded range. The table shows covered days versus calendar days and marks partial months.

Reset/replacement boundaries, unmarked decreases, and changes of unit are excluded from allocation. Same-day changes lack elapsed time for allocation and are flagged as omitted. Zero consumption is retained as a known value. Unknown consumption remains unavailable rather than becoming zero.

The chart bundle loads when history is opened. Existing Firestore reads provide all required data.

Run npm test for monthly allocation tests, including cross-month intervals, leap years, year boundaries, omitted intervals, same-day changes, and unit changes. In the app, check a meter with at least two readings, inspect its bars and interval table, and confirm monthly coverage. Editing or deleting a reading should update both views.

The 16 dependency advisories found during this stage were resolved by updating the dependency tree, including Firebase 13.5.1, Vite 8.4.6, ESLint 10.17.0, and typescript-eslint 8.77.0. npm audit reports zero known vulnerabilities for the resulting lockfile. After restarting Vite, verify Google sign-in, household loading, reading saves, and charts in the browser.

## Offline access on a trusted device

Offline access is opt-in. Sign in online, open Offline access on this device, and choose Enable on this trusted device and reload. The app attempts multi-tab IndexedDB persistence before starting data queries. If browser persistence fails, it falls back to the current tab's in-memory cache and explains that limitation.

Load the household, dashboard, and history online before disconnecting. Only previously loaded data is available offline. A successful server household check creates an account- and project-specific local verification receipt. During a network outage, the app may show the cached household only for an account with that receipt. The app labels cached household data with the last verification time and rechecks access when the browser reports a restored connection. An explicit permission denial clears the receipt and hides the household. Sign-out also removes the receipt. This receipt controls offline display only. Firestore Security Rules continue to authorize all server operations.

Offline access reflects the last successful verification. Membership changes cannot be checked while disconnected. Cached documents remain in browser storage after sign-out, so enable this feature only on a trusted device. Clear this site's browser data to erase saved copies and reset the preference. The app does not cache Firebase credentials itself.

Save and delete controls are disabled when the browser reports offline or a server check cannot confirm Firebase connectivity. Reading transactions retain their conflict checks and require connectivity. A meter write interrupted after submission may remain pending and synchronize when connectivity returns. Cached lists with no records say no cached data is available, rather than claiming the server collection is empty.

Household data uses the opt-in Firestore cache. The PWA service worker separately caches application files for offline startup after its first successful installation.

Manual verification:
1. Enable offline access while online and wait for server-synchronized meters and readings.
2. Disconnect the device, keeping the app open. Confirm the offline banner, cached dashboard/history, and disabled Save controls.
3. Reconnect and confirm synchronization resumes. Check sign-out and sign-in again online.
4. In a separate browser profile without saved data, verify offline access cannot show the household.

### Firebase connection indicator

Browser navigator.onLine describes network availability and can remain true on a LAN without internet. The app confirms Firebase connectivity by reading its household document from the server with a five-second timeout. It repeats this check every 30 seconds while the page is visible and when it gains focus. These checks use Firestore reads, including the membership-rule lookup. Checks stop when the household component unmounts and are skipped while the page is hidden.

A functioning localhost Vite server does not count as a Firebase connection. A failed or timed-out server check switches to saved data for a previously verified account and disables saving. A successful subsequent check restores online operation. Permission and authentication denials always reject household access. Connection-loss detection may take up to about 35 seconds while the browser continues to report its LAN as available.

## PWA installation and offline startup

vite-plugin-pwa generates a manifest and a service worker scoped to /apartment/. Application HTML, JavaScript (including the statistics chunk), CSS, and icons are precached. The service worker's fetch strategies cover application assets. Firebase requests use the SDK and its opt-in data cache.

The manifest includes standalone display, a house-and-meter icon, 192/512 PNG icons, a maskable icon, and an Apple touch icon. Open the published HTTPS site in Safari on iPhone and use Share → Add to Home Screen. In Android Chrome, use the browser's install menu.

When a new app version is waiting, Update and reload appears. The user must confirm after saving changes in every open Apartment tab. Choosing Later keeps the current version running. Old application caches are cleaned when the new worker activates.

To test locally, use production preview:
1. Run npm run build, then npm run preview.
2. Open http://localhost:4173/apartment/. This is a separate origin from the dev server, so sign in and enable offline access here too.
3. Wait for App files are ready for offline use, then load the dashboard and history while connected.
4. Disconnect, reload the page, and confirm the app and cached household data load. Signing in for the first time requires a connection.
5. Reconnect and verify Firebase connectivity and synchronization resume.

The service worker is inactive during npm run dev. Installation on a phone should be tested using the published GitHub Pages HTTPS address.

The PWA build's workbox-build dependency currently requires a scoped glob override to ^14.0.6 to avoid known advisories. Its globSync API is exercised by the production build. npm audit reports zero known vulnerabilities with the updated lockfile.

## JSON backups, CSV exports, and import

Backups and export appears below the meters after household access is granted. Both export actions read the server, so connect first.

JSON format apartment-backup version 1 includes the household ID/name/optional creation time, all meters, and all readings. Firestore timestamps are encoded with integer seconds and nanoseconds. Membership is administered in Firebase Console. The backup contains user UIDs and should be stored privately. CSV exports reading IDs, meter names/types, reading dates/values/units, counter events, creation/modification attribution, and the optional source creator. CSV uses UTF-8 BOM, quoted fields, and formula neutralization for spreadsheet text cells.

Import supports JSON files up to 20 MB. Selecting a file validates it before writing and compares its IDs with current server data. The preview reports missing records, matching records, and conflicting IDs. Matches compare meter fields or reading date/value/unit/event/meter. Existing attribution is retained when a matching record is skipped. Conflicts block import. Household profile and membership are managed separately in Firebase Console.

Import preserves IDs, adds missing meters first, and then adds missing readings. It uses transactions of at most five records, with a second conflict check at commit time. Each transaction is atomic, but the complete import can span multiple transactions. If interrupted, the operation reports confirmed additions. Retry the same file to skip committed records and resume. This also handles a lost commit response without creating duplicate IDs.

Restored readings record the authenticated importer and server creation/modification times as the actual write attribution. Original source attribution is retained in the optional source map, whose fields are immutable on subsequent edits. Source attribution comes from the backup file and is not an authenticated identity claim. Imports can restore historical readings for inactive meters and prior units. The referenced meter must exist and household membership is still required.

Publish the updated firestore.rules before restoring missing readings. The source field is validated independently and cannot grant membership. Existing normal reading creation continues to require the current meter unit and an active meter. Ordinary edits preserve source attribution.

Manual checks:
1. Export JSON and CSV and confirm your meter names, units, and dates.
2. Select that JSON for preview. With no intervening edits, expect zero additions and all records skipped.
3. Edit a value in a copy of the JSON while retaining its ID. Preview should report a conflict and disable Import missing records.
4. To test restoration, export a temporary reading, delete only that test reading in the app, and preview the saved JSON. Confirm the missing reading before importing.
5. Check the restored reading, its source creator and importer. Preview the same file again and expect it to be skipped.
6. Verify in Rules Playground that a nonmember cannot read or create imported records and a member cannot forge the actual creator, mutate source attribution on update, or grant membership.

npm test covers JSON round trips, timestamp precision, malformed inputs, duplicate IDs, missing meter references, conflicts, resumable import matching, and CSV quoting/formula safety.
