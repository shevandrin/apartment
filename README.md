# Apartment

Apartment tracks household utility meter readings. The current stage provides Google sign-in and sign-out.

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

The initial [rules](firestore.rules) allow an authenticated user to get a household document by ID when that household contains a membership document for their Firebase UID. Collection queries, direct reads of subcollections, and all client writes are denied. Meter and reading access will be added with their own rules when those features are implemented.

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
