import XCTest

// Run on a fresh, disposable iPhone simulator. No reset, test-only app
// hooks, remote accounts, credentials or external services are needed.
final class FirstVisitTests: XCTestCase {
    @MainActor
    func testPracticeThenCreateAndReopenProfile() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments.append("--forum-export-check")
        app.launch()
        defer { app.terminate() }

        let web = app.webViews.firstMatch
        let demo = web.buttons["Show me around"]
        XCTAssertTrue(demo.waitForExistence(timeout: 75), "No first-visit screen")
        // On a short phone this action can lie below the fold.
        if !demo.isHittable { web.swipeUp() }
        demo.tap()

        let leave = web.buttons["Leave example"]
        XCTAssertTrue(leave.waitForExistence(timeout: 15), "Practice did not open")
        leave.tap()

        // The setup form has one text field. WebKit can expose its label
        // or its placeholder, depending on the system keyboard.
        let nickname = web.textFields.firstMatch
        XCTAssertTrue(nickname.waitForExistence(timeout: 15), "Setup did not return")
        if !nickname.isHittable { web.swipeDown() }
        nickname.tap()
        nickname.typeText("River")
        let submit = web.buttons["Continue"]
        XCTAssertTrue(submit.waitForExistence(timeout: 10))
        XCTAssertTrue(nickname.value as? String == "River", "Nickname was not entered")
        XCTAssertTrue(submit.wait(for: \.isHittable, toEqual: true, timeout: 15),
                      "Keyboard covers Continue")
        submit.tap()
        print("FORUM_CHECK submitted")

        assertProfileHome(app, stage: "Registration")
        print("FORUM_CHECK registered")
        let before = comparisonLabel(in: app)
        print("FORUM_CHECK compared")
        app.terminate()
        XCTAssertTrue(app.wait(for: .notRunning, timeout: 15))
        app.launch()
        print("FORUM_CHECK relaunched")
        assertProfileHome(app, stage: "Reopening")
        let after = comparisonLabel(in: app)
        // Check the on-screen fingerprint without printing either value.
        XCTAssertTrue(!before.isEmpty && before == after, "The saved contact comparison changed")
        print("FORUM_CHECK recovered")
        tryExportTwice(app, comparison: after)
    }

    @MainActor
    private func tryExportTwice(_ app: XCUIApplication, comparison: String) {
        // The contact card is already open. Never choose a folder or save
        // to a sync provider. The picker must be reusable after cancelling.
        for attempt in 1...2 {
            let web = app.webViews.firstMatch
            let save = web.buttons["Save as a file"].firstMatch
            XCTAssertTrue(save.waitForExistence(timeout: 15), "Missing file action")
            if !save.isHittable { web.swipeUp() }
            XCTAssertTrue(save.wait(for: \.isHittable, toEqual: true, timeout: 12),
                          "Cannot reach Save as a file")
            save.tap()
            let filesSave = app.buttons["Save"].firstMatch
            // The first Files extension launch after a fresh simulator boot
            // can outlive the presenting animation. Its controls have to be
            // visible together. A stage identifier alone cannot pass this.
            guard filesSave.waitForExistence(timeout: 105) else {
                let snapshot = app.debugDescription
                let stages = ["navigation", "approved", "handoff", "accepted", "destination",
                              "filename", "staging", "writing", "written", "presenting", "presented"]
                let step = stages.first { snapshot.contains("forum-export-" + $0) } ?? "no navigation"
                let failure = snapshot.contains("Couldn’t save the file")
                print("FORUM_CHECK export \(step) alert=\(failure)")
                pickerState(app)
                XCTFail("No Save action in Files on attempt \(attempt)")
                return
            }
            guard let cancel = filesCancel(in: app, web: web) else {
                pickerState(app)
                XCTFail("No named Files cancel or close control on attempt \(attempt)")
                return
            }
            XCTAssertTrue(filesSave.exists, "Save disappeared before dismissal")
            print("FORUM_CHECK picker \(attempt)")
            cancel.tap()
            // The underlying card has its own Close button. Wait for the
            // native Save action to leave, then check the same card again.
            XCTAssertTrue(filesSave.waitForNonExistence(timeout: 15), "Files did not dismiss")
            XCTAssertTrue(save.wait(for: \.isHittable, toEqual: true, timeout: 15),
                          "Contact card did not return")
            let returned = visibleComparison(in: web)
            XCTAssertTrue(!returned.isEmpty && returned == comparison, "Contact card changed after cancelling")
        }
    }

    // Restrict logs to categories and counts. Never report UI text,
    // accessibility identifiers, filenames or the selected location.
    @MainActor
    private func pickerState(_ app: XCUIApplication) {
        let buttons = app.buttons
        print("FORUM_CHECK picker buttons=\(buttons.count) bars=\(app.navigationBars.count) toolbars=\(app.toolbars.count)")
        print("FORUM_CHECK controls save=\(buttons["Save"].firstMatch.exists) cancel=\(buttons["Cancel"].firstMatch.exists) close=\(buttons["Close"].firstMatch.exists)")
        print("FORUM_CHECK surfaces alerts=\(app.alerts.count) sheets=\(app.sheets.count) progress=\(app.activityIndicators.count)")
    }

    @MainActor
    private func filesCancel(in app: XCUIApplication, web: XCUIElement) -> XCUIElement? {
        // Files may expose an X as Close. Never choose Save, a button by
        // position, or the web sheet's identically named dismissal control.
        let name = #"(Cancel|Close)( Button)?"#
        let named = NSPredicate(format: "label MATCHES[c] %@ OR (label == '' AND identifier MATCHES[c] %@)",
                                name, name)
        for bar in [app.navigationBars, app.toolbars] {
            let action = bar.buttons.matching(named).firstMatch
            if action.exists && action.isHittable { return action }
        }
        let actions = app.buttons.matching(named)
        guard actions.firstMatch.waitForExistence(timeout: 8) else { return nil }
        let excluded = web.exists ? web.buttons.matching(named).allElementsBoundByIndex.map { $0.frame } : []
        return actions.allElementsBoundByAccessibilityElement.first { action in
            action.isHittable && !excluded.contains { $0.intersects(action.frame) }
        }
    }

    @MainActor
    private func comparisonLabel(in app: XCUIApplication) -> String {
        let web = app.webViews.firstMatch
        let settings = web.buttons["Settings"].firstMatch
        XCTAssertTrue(settings.waitForExistence(timeout: 8), "Missing Settings")
        settings.tap()
        let card = web.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "My contact card")).firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 10), "Missing contact card action")
        if !card.isHittable { web.swipeUp() }
        card.tap()
        return visibleComparison(in: web)
    }

    @MainActor
    private func visibleComparison(in web: XCUIElement) -> String {
        let comparison = web.descendants(matching: .any).matching(NSPredicate(
            format: "label MATCHES %@", "[0-9A-F]{4}( [0-9A-F]{4}){4}"
        )).firstMatch
        guard comparison.waitForExistence(timeout: 8) else {
            XCTFail("No comparison code was shown")
            return ""
        }
        if !web.frame.intersects(comparison.frame) { web.swipeDown() }
        XCTAssertTrue(web.frame.intersects(comparison.frame), "Comparison code is offscreen")
        return comparison.label
    }

    @MainActor
    private func assertProfileHome(_ app: XCUIApplication, stage: String) {
        let web = app.webViews.firstMatch
        let invite = web.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Invite someone")).firstMatch
        guard invite.waitForExistence(timeout: 60) else {
            // Return only a known category, never a hierarchy or screen contents.
            let labels = web.debugDescription
            let signs = [
                ("can’t create a profile", "unsupported signing"),
                ("Couldn’t save your profile", "save failed"),
                ("Your profile was saved", "saved but could not reopen"),
                ("Can’t open your profile", "storage unavailable"),
                ("Open in a browser", "unsupported environment"),
                ("Continue as", "profile requires confirmation"),
                ("Enter a name", "name required"),
                ("Still saving", "save pending"),
                ("Saving profile", "save started"),
                ("Hi, River", "home heading without invite action"),
                ("Settings", "settings available without invite action"),
                ("Continue", "still at setup"),
                ("Leave example", "still in practice")
            ]
            let reason = signs.first { sign in labels.contains(sign.0) }?.1 ?? "no known screen"
            XCTFail("\(stage) did not reach invitations (\(reason))")
            return
        }
        // Accept either the welcome heading or the saved-profile footer.
        // Do not open or log a contact code to check the visible profile.
        let profile = web.descendants(matching: .any).matching(NSPredicate(
            format: "label CONTAINS %@ OR (label CONTAINS %@ AND label CONTAINS %@)",
            "Hi, River", "River", "Saved on this device"
        )).firstMatch
        XCTAssertTrue(profile.waitForExistence(timeout: 10), "Expected the original nickname")
        XCTAssertFalse(web.buttons["Continue"].exists, "Unexpected profile setup")
        XCTAssertFalse(web.buttons["Leave example"].exists, "Still in practice")
    }
}
