# Versions and rollback

Every version stays available:
- GitHub releases `dispatch-v<version>` (never deleted) with all builds and checksums.
- On the PC, `C:\Projects\SoftwareProjects\Dispatch`:
  - `Builds\iPhone\Dispatch-<version>.ipa`: every iPhone build.
  - `Builds\Windows\`: every downloaded Windows installer and portable build.
  - `App\<version>\Dispatch.exe`: each installed Windows version, side by side.
  - `history.csv`: what the updater did and when. `current-version.txt`: what the shortcut opens.

## Roll back Windows
```
powershell -ExecutionPolicy Bypass -File C:\Projects\SoftwareProjects\Dispatch\Update-Dispatch.ps1 -Version 0.1.0
```
The desktop shortcut then opens that version. The scheduled updater moves it forward again at the next new release;
to stay on an old version, pause it first: `Disable-ScheduledTask -TaskName 'Dispatch Updater'`.

Mail, drafts and queued changes are not stored in the version folders (WebView2 profile under
`%LOCALAPPDATA%\app.dispatch.mail`, sign-ins in Windows Credential Manager), so switching versions keeps them.
Mail itself always stays with Outlook/Gmail.

## Roll back iPhone
Install the older `Builds\iPhone\Dispatch-<version>.ipa` with Sideloadly. Same bundle id, so it replaces the app.

## Roll back the code
Each release notes its commit. `git revert` the change on the branch and push: a new version is built.
