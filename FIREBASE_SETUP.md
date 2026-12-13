# Hoofprints Firebase setup

## Enable sign-in

In Firebase Console, open **Build → Authentication → Sign-in method** and enable:

- **Email/Password**
- **Google**

Add the deployed website domain to **Authentication → Settings → Authorized domains** if Firebase does not add it automatically.

## Create the database

Open **Build → Firestore Database**, create the database, then deploy the included rules:

```sh
npx firebase-tools deploy --only firestore:rules
```

The rules restrict each player's profile and game-state documents to that signed-in player. The current browser prototype still lets a player write their own game state, so values such as coins are not protected against cheating. Competitive trading and auctions need server-verified Cloud Functions before they are enabled.

## Run locally

```sh
npm install
npm run dev
```

## Publish from GitHub

The workflow in `.github/workflows/firebase-hosting.yml` builds and deploys the site to the existing Firebase Hosting site `hoofprints` when manually started from GitHub Actions.

1. Create a Firebase service account with permission to deploy Firebase Hosting for project `hoofprints-c593e`.
2. In GitHub, open **Settings → Secrets and variables → Actions → New repository secret**.
3. Name the secret `FIREBASE_SERVICE_ACCOUNT_HOOFPRINTS_C593E` and paste the service-account JSON as its value. Do not commit this JSON to the repository.
4. Open **Actions → Deploy Firebase Hosting → Run workflow**.

The deployment publishes to `https://hoofprints.web.app`. The workflow deploys hosting only; Firestore rules are deployed separately with `npx firebase-tools deploy --only firestore:rules` or from the Firestore Rules tab in the console.

## Local preview

```sh
npm install
npm run dev
```
