# Connecting real accounts (app registrations)

Dispatch signs in with OAuth through the system browser and never sees passwords. Microsoft and Google both require
the app to be registered once, under the owner's own developer accounts. This is the one setup step that needs the
owner, because it creates resources in their Microsoft and Google accounts. Client IDs are public identifiers, not
secrets, and go into `Dispatch/config/oauth.json` (Windows) and `ios/project.yml` (iPhone).

## Microsoft (Outlook.com and Microsoft 365)
1. https://entra.microsoft.com → App registrations → New registration.
   - Name: Dispatch. Supported account types: *Accounts in any organizational directory and personal Microsoft accounts*.
2. Authentication → Add a platform → *Mobile and desktop applications*. Redirect URIs:
   - `http://localhost` (Windows; any port is accepted)
   - `msauth.app.dispatch.mail://auth` (iPhone)
   - *Allow public client flows*: Yes. No client secret.
3. API permissions → Microsoft Graph → Delegated: `User.Read`, `Mail.ReadWrite`, `Mail.Send`, `Calendars.ReadWrite`,
   `Contacts.Read`, `offline_access`.
4. Copy the *Application (client) ID*.

Unverified: whether a personal Microsoft account can still create app registrations without an Azure/Entra tenant.
If the portal refuses, a free Azure account creates the tenant (no charge for app registrations).

## Google (Gmail and Google Workspace)
1. https://console.cloud.google.com → new project "Dispatch".
2. APIs & Services → Enable: Gmail API, Google Calendar API, People API.
3. OAuth consent screen → External → app name Dispatch; add your Gmail address as a *test user*.
   Scopes: `gmail.modify`, `calendar`, `contacts.readonly`, `openid`, `email`, `profile`.
4. Credentials → Create OAuth client ID:
   - *Desktop app* (for Windows). Google issues a "client secret" for desktop clients and documents it as not
     confidential for installed apps; it is entered in Dispatch's Settings on the PC, not built into the app.
   - *iOS*, bundle id `app.dispatch.mail` (for iPhone; no secret).
5. Copy both client IDs.

Known limits (from Google's documentation, to confirm in testing):
- While the consent screen is in *Testing*, Google expires refresh tokens after 7 days for Gmail scopes, so Dispatch
  will ask you to sign in again weekly. Publishing the app "In production" without verification removes that limit for
  a personal app but shows an "unverified app" warning at sign-in.
- University Google Workspace accounts can be blocked by the administrator for unverified apps. Dispatch can't bypass
  that; the fallback is the official app for that account.

## iCloud and other email (no registration needed)
Use **Add iCloud / other email** in Dispatch. Most providers need an *app-specific password* rather than your normal one:
- iCloud: account.apple.com › Sign-In and Security › App-Specific Passwords (needs two-factor authentication on).
- Yahoo / AOL: Account Security › Generate app password. Fastmail: Settings › Privacy & Security › App passwords.
- Gmail without the Google registration: myaccount.google.com/apppasswords (labels then appear as folders).
The password is stored in Windows Credential Manager or the iPhone Keychain (`dispatch.tokens.imap:<address>`), never in files.
Removing the account in Settings deletes it. Revoke the app password at the provider to cut access completely.
