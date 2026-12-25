# Product

<!-- impeccable:product-schema 1 -->

<!-- About Signal only. Written from this branch's README and code and the owner's recorded decisions. Lines marked (assumed) are not confirmed by the owner. -->

## Platform

web

## Users

- The owner, plus one family member they share the app with. It is a personal app, sideloaded with Sideloadly, not published.
- They open it to watch YouTube on an iPhone, often one-handed: pick something from Home, catch up on subscriptions, or find a particular video. (Situation assumed.)
- It must stay simple enough for someone who never reads instructions. (Assumed from "simple to use still".)

## Product Purpose

Signal is a video app built on YouTube, with its own player and signed-in browsing and subscriptions. Success is finding something to watch in seconds and having it start at once, keep playing in the background, and not stall.

## Positioning

YouTube's videos and your own subscriptions in an app shaped around one household: Signal's own player, sponsor skipping, and controls that can be customised.

## Operating Context

- The screens in `Signal/Web/` are a full-screen web view inside a native Swift shell (`platform: web`). The player, Picture in Picture and Lock Screen controls are native and lie over or behind the page.
- iPhone first, portrait apart from full-screen video. Also runs on iPad.
- Screen changes reach the phone only through a new IPA.

## Capabilities and Constraints

- Home has five tabs: Home, Subs, Music, Live, More. More lists Gaming, Podcasts, News, Sports, Learning, and Fashion & Beauty. The bottom bar is Home, Shorts, Create (+) and You; Shorts can be hidden in Settings.
- A video card carries: thumbnail, length or Live, Members only and scheduled badges, watched progress, title, channel, views, age, and Like, Comments, Save and More.
- Save keeps a list on the phone. Create opens YouTube for uploading. Live chat can be read, and written in when signed in.
- **Keep YouTube requests low.** A design may not need extra requests: no new data per card, no extra shelves that must be fetched, no autoplaying previews beyond what exists.
- Opening the app must never cut off sound from another app.
- Scrolling must stay smooth: no scroll-driven transforms, no non-passive touch listeners on scrolling areas, no animated blur or layout.
- Every gesture also has a button.
- `orbit-app/signal/` on the owner's laptop is where these screens were originally kept, and it can be older than this branch. Check which is newer before copying either way.

## Brand Commitments

- Name: Signal. It is a video app and looks different from Orbit, the music app in the same repository.
- App icon: Header Wedge (a yellow striped S on a starfield with four coloured streaks). Start screen: Shoot from Black.
- Existing assets: `Signal/Web/signal-header.svg`, `signal-wordmark.svg`, `signal-loader.svg`, `Signal/Assets.xcassets/`.
- The owner's motion picks (`motion.js`, `custom.js`, Settings > Look > Customisation) stay available and keep their defaults.

## Product Principles

- Videos come first; the app around them gets out of the way.
- Simple to use: a redesign adds no buttons, and each page has one obvious main action.
- Resting controls are plain. Personality belongs in motion and in the header.
- Show the owner options before building a new look, and build only what they approve.

## Accessibility & Inclusion

- Text and icons must be readable on whatever is behind them; touch targets are at least 44 points.
- Respect Reduce Motion.
