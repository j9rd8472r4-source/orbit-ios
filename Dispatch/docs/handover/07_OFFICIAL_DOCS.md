# Technical reference links
Official documentation checked during handover preparation (7 December 2026). These are research starting points, not evidence of a working integration. Recheck current API limits, permissions, SDK versions and pricing during implementation.

## Microsoft
- Outlook mail API overview: https://learn.microsoft.com/en-us/graph/api/resources/mail-api-overview
- Organising mail: https://learn.microsoft.com/en-us/graph/outlook-organize-messages
- Delta sync: https://learn.microsoft.com/en-us/graph/delta-query-overview
- Message delta: https://learn.microsoft.com/en-us/graph/api/message-delta
- Immutable IDs: https://learn.microsoft.com/en-us/graph/outlook-immutable-id
- Creating/sending messages: https://learn.microsoft.com/en-us/graph/outlook-create-send-messages
- Change notifications: https://learn.microsoft.com/en-us/graph/outlook-change-notifications-overview

## Google
- OAuth: https://developers.google.com/identity/protocols/oauth2
- Gmail sync: https://developers.google.com/workspace/gmail/api/guides/sync
- Gmail push: https://developers.google.com/workspace/gmail/api/guides/push
- Restricted-scope verification: https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification
- Calendar reference: https://developers.google.com/workspace/calendar/api/v3/reference
- Calendar sync: https://developers.google.com/workspace/calendar/api/guides/sync
- Calendar push: https://developers.google.com/workspace/calendar/api/guides/push

## Apple / WebKit
- APNs app setup: https://developer.apple.com/documentation/usernotifications/registering-your-app-with-apns
- Notification relay: https://developer.apple.com/documentation/usernotifications/setting-up-a-remote-notification-server
- APNs tokens: https://developer.apple.com/help/account/capabilities/communicate-with-apns-using-authentication-tokens
- iOS Home Screen Web Push: https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
- Declarative Web Push: https://webkit.org/blog/16535/meet-declarative-web-push/

Verify separately before committing: Apple membership/capabilities, actual free signing profile, Windows delivery mechanism, Google Workspace administrator consent, current free-tier hosting and Pub/Sub pricing, provider storage quotas, any planned local archive import and open-source component licences.
