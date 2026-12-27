# The Forum on iPhone

**Engineering preview 0.1.0 · fictional messages only.** This is an Xcode project for local evaluation. It has no Apple developer team, signing certificates, store account, analytics or remote launch service. A source ZIP cannot be installed from Files on an iPhone.

The earlier [simulator run](https://github.com/kafka-esq/the-forum/actions/runs/52089434110) recovered the same comparison code on relaunch. The first attempt to export a card failed to find a Files picker. This revision retests that handoff with the 2.22.2 browser client. No physical device result is implied.

Two subsequent simulator runs on this branch reached the native export presentation after recovery. In [the first run](https://github.com/kafka-esq/the-forum/actions/runs/52091597037), Save appeared but the test did not find Cancel. In [the second](https://github.com/kafka-esq/the-forum/actions/runs/52093881484), Save did not appear within the test window. [Another run](https://github.com/kafka-esq/the-forum/actions/runs/52096082696) stopped at the immediate nickname check, before reaching the picker. [The next attempt](https://github.com/kafka-esq/the-forum/actions/runs/52098058894) confirmed the typed nickname, recovered the profile and found Save in Files. It could not identify an actionable cancellation button.

In [the next simulator check](https://github.com/kafka-esq/the-forum/actions/runs/52100543877), Files exposed a single native navigation bar containing Save. The underlying web control still appeared reachable, so the test stopped before trying a gesture. The current check first looks for an enabled Cancel, Close or Dismiss button in the native navigation bar or toolbar. Without one, it swipes down only on a single hittable native bar containing Save. Each attempt must expose Save and report either [picker cancellation](https://developer.apple.com/documentation/uikit/uidocumentpickerdelegate/documentpickerwascancelled%28_%3A%29) or [interactive dismissal](https://developer.apple.com/documentation/uikit/uiadaptivepresentationcontrollerdelegate/presentationcontrollerdiddismiss%28_%3A%29) for the current picker. The test checks that the temporary folder disappeared, the same card returned and another export can start. It never saves to a provider. Physical iPhone testing remains open.

## Open it on a Mac

1. Use a fresh checkout or extract the entire source kit. Keep the parent folder intact. Xcode reads the bundled client one level above this folder.
2. Open **Forum.xcodeproj** in Xcode with an iOS Simulator runtime. Select the **Forum** scheme and an unused iPhone simulator with iOS 17 or newer. Press **Run**. No Node installation or web server is required.
3. Choose **Show me around** to enter a private practice room. Leave the example, choose a fictional nickname and tap **Continue**. Close the app completely and open it again from the simulator's Home Screen. You should find the same profile.
4. To check identity, open Settings → My contact card before and after the restart. Compare all five groups privately. Do not share the code, a screenshot or a profile backup in a report.

The simulator test needs an unused simulator. Run **Product → Test** there before setting up a profile. For a command line run, from the parent directory list devices with `xcrun simctl list devices available`. Choose the ID of a disposable simulator. The script never erases a simulator.

```sh
sh ios/check.sh YOUR_SIMULATOR_UDID "$(mktemp -d)"
```

The test uses the English interface and synthetic data. Keep the resulting Xcode logs and automatic screen recordings private. Delete the disposable simulator and test output when finished. Do not test on someone else's installation.

## What stays on the phone

- The app reads the same standalone client as the browser download. It uses a persistent WebKit data store and no remote start page. Its profile is separate from Safari. A nickname alone cannot recover an identity.
- The app switcher has a privacy cover. It does not lock the app. Anyone with access to the unlocked app can use its profile. Deleting the app or losing local storage can lose the profile. Protect the backup file and its recovery key separately.
- Only the bundled page can open inside this view. Links opened by the user go to other apps. Linking to a desktop community still requires a separate running desktop peer.
- Signed contact cards can be compared in person or on a trusted call. An invitation is never permission to share unrelated conversations. A website's private relay is unavailable inside this local build. Use direct connections or exchange encrypted files where supported.
- The app asks to use the camera only when you choose it to scan. There is no background delivery guarantee. The system can suspend the app.

## Before testing with people

Start with two disposable profiles on different devices. Verify the card comparison, a cancelled invitation and a fresh invitation. Try the camera with permission refused. Verify manual entry still works. Save an encrypted update to Files, cancel once and retry. Import it twice and check that the post appears once. Never use a profile backup to send a conversation.

Repeat with both phones disconnected. Force quit and reopen, then reconnect with fresh approval. Verify the correct conversation, draft policy, current plan and original post. Test an in-place upgrade and an explicit encrypted restore to a clean installation. Compare identities before removing the old installation. Include large text, VoiceOver, keyboard navigation and rotation. Check private screens in the app switcher. Treat any unrequested disclosure, identity change or lost post as a release blocker.

[Release requirements](https://github.com/kafka-esq/the-forum/blob/main/docs/iphone.md) · [Licence terms](../LICENSE)
