# From an invitation to the iPhone app

**Proposed release path · private beta.** Today we ship a [browser client](first-conversation.md). We have no signed iOS build, TestFlight group or App Store listing. The iPhone app should let someone open an invitation from a friend, check who sent it, choose a name and start talking. They should never have to locate an HTML file.

## The first build worth installing

1. Open a private invitation from Messages or scan a QR code. Show who the invitation is from, what the other person will learn and an easy way to leave. Opening a link must never approve a connection.
2. Return from the Home Screen in airplane mode. Open the same board, change a plan and see what is still only on this phone. Retain history across upgrades. A clean installation must never claim to have recovered a previous identity automatically.
3. Reconnect to a browser or terminal with both people's approval. Verify that the change arrives once and the original remains available. Complete a three-person agreement and let the guests keep talking after the organizer leaves.
4. Use the system share sheet and file picker for invitations, offline transfers and recovery. Ask for the camera only when scanning. Leave a manual route for anyone who refuses.

Start in a private Xcode project. Evaluate [Capacitor](https://capacitorjs.com/docs) with the local client assets bundled in the app and a small set of native interfaces for the tasks above. Keep signing, invitations and conversation data independent of the store. A web view alone does not demonstrate the value required by [App Review guideline 4.2](https://developer.apple.com/app-store/review/guidelines/#minimum-functionality). Do not load a remotely supplied client into a view with privileged native access.

The bundled client needs its own stable local storage. Do not assume Safari’s keys, cookies, service worker or profile are available inside the app. Test an explicit encrypted move to an empty installation with a recovery key kept separate. Check cancellation, a failed import, suspension during a write, an interrupted upgrade and launch without a network. Check both direct connections and optional private forwarding. Verify the operator and address are visible before forwarding. Test on physical phones using separate networks and a keyboard, larger text and VoiceOver.

The current browser and terminal agreement supports three people. A phone linked to a larger desktop community still needs its own running desktop peer. Test an independent phone signing a reply in the same larger community before advertising that capability. Changing distribution alone cannot deliver it.

## Before external testing

- **Safety.** Implement and exercise filtering, blocking, reporting, timely handling and a published contact as described in [guideline 1.2](https://developer.apple.com/app-store/review/guidelines/#user-generated-content). Check what happens when the organizer is away. Show exactly which material someone chooses to report. Never forward a private history automatically. Test with fictional content.
- **Privacy and exit.** Map each route, including optional relays, backups and reports. Prepare a privacy policy, [store disclosures](https://developer.apple.com/app-store/app-privacy-details/) and an in-app way to remove the profile. Address [account deletion](https://developer.apple.com/support/offering-account-deletion-in-your-app/) for any accounts offered. Explain which copies other people can retain.
- **Review.** Check the exact [licences](rights.md), dependencies, signing and distribution terms before shipping. Complete the [encryption assessment](https://developer.apple.com/help/app-store-connect/manage-app-information/overview-of-export-compliance/). Provide Apple with a complete review path using disposable profiles, working sample invitations and instructions for both ends. No access to a real community should be needed.
- **Evidence.** Follow the [device worksheet](device-check.html), [independent review](review.md) and [voluntary trial](adoption.md). Record the build and device, including failures and skipped checks. A simulator or an agent cannot sign off physical hardware or voluntary return.

## Distribution decisions

Get the owner’s approval before a paid [Apple Developer Program enrollment](https://developer.apple.com/programs/enroll/), inviting testers or publishing. Choose the seller identity deliberately. Sign and archive in Xcode, upload to App Store Connect, test privately with the team, then submit the first external build for [TestFlight review](https://developer.apple.com/testflight/). Keep public release manual. A public App Store release needs a separate decision, completed listing, screenshots, age rating, support details and [App Review](https://developer.apple.com/app-store/submitting/).

## Repeatable responsiveness check

From a built checkout with Playwright installed, point CHROMIUM at the Chromium executable and run the following command.

```sh
python3 -B browser-tests/long-history.py --sizes 500 2000 --repeat 3
```

This injects fictional histories into a disposable practice page in memory. It measures room changes, one incoming post, unchanged refresh and return. Layout is elapsed main-thread time through a forced layout read in milliseconds. The final columns count displayed posts and whether a previously visible element survived. Compare identical viewport, browser, fixture and host. Use real phones to measure taps, accessibility, keyboard latency and storage under pressure. These timings exclude network delivery, signature checks and persistent writes.
