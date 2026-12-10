# Google Play Data safety answers

Use these when filling in Play Console → App content → Data safety. They match `public/privacy.html`;
update both together.

## Overview
- Does your app collect or share any of the required user data types? **Yes**
- Is all of the user data collected by your app encrypted in transit? **Yes** (HTTPS / TLS to Firebase and Google APIs)
- Do you provide a way for users to request that their data is deleted? **Yes**: in the app (Team & settings → Delete my account)
  and at the web link `https://meetsnap-1f09da.web.app/delete-account`.
- Account creation: **the app lets users create an account** (email/password, Google, guest).
  Delete account URL: `https://meetsnap-1f09da.web.app/delete-account`.

## Data types (collected, not shared)
"Shared" means given to a third party for its own use. Google (Firebase, Gemini API) acts as a service provider here, which Play
does not count as sharing.

| Category | Data type | Collected | Optional? | Purposes | Notes |
|---|---|---|---|---|---|
| Personal info | Name | Yes | Optional (guests can skip an account; a display name is needed to sign emails) | App functionality, Account management | Profile and account |
| Personal info | Email address | Yes | Optional (not needed for guest use) | App functionality, Account management | Firebase Authentication |
| Personal info | User IDs | Yes | Required | App functionality, Account management | Firebase uid |
| Contacts? | No | | | | The app does **not** read the phone's contacts. Business-card details the user types or scans are "Other user-generated content" below. |
| App activity | Other user-generated content | Yes | Required for the app's purpose | App functionality | Leads: contact details from business cards, notes, AI-written qualification and email drafts |
| Photos and videos | Photos | Yes | Optional | App functionality | Only a small thumbnail of the business card is stored. Card reading runs on the device when Gemini Nano is available; otherwise the image goes to the Gemini API |
| Audio | Voice or sound recordings | **No** (processed on the device / by the system speech service, not stored or sent by the app) | | | If Play's reviewer asks: audio is turned into text by Android's speech recognizer; MeetSnap only receives the text |
| App info and performance | Crash logs / Diagnostics | No | | | Error reporting (Tracebase) only runs on the developer's machine, never in release builds |
| Device or other IDs | Device or other IDs | Yes | Required | Fraud prevention, security; App functionality | Play Integrity (App Check) and Firebase installation ID (Remote Config) |

Data processed only on the device (Gemini Nano, speech recognition) does not count as "collected".

## Permissions to justify
- `CAMERA`: scanning business cards.
- `RECORD_AUDIO`: voice notes, turned into text on the device or by the system speech service. No audio is stored.

## Not applicable
- No ads, no ad ID, no location, no financial or health data, no data sold.
- Target audience: 16 and over (business tool).
