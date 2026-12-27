import XCTest

// Run on a fresh, disposable iPhone simulator. No reset, test-only app
// hooks, remote accounts, credentials or external services are needed.
final class FirstVisitTests: XCTestCase {
    @MainActor
    func testPracticeThenCreateAndReopenProfile() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launch()
        defer { app.terminate() }

        let web = app.webViews.firstMatch
        let demo = web.buttons["Show me around"]
        XCTAssertTrue(demo.waitForExistence(timeout: 30), "No first-visit screen")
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
        // Return submits the actual form even if the software keyboard has
        // just resized the view and the button is still moving.
        nickname.typeText("\n")

        assertProfileHome(app, stage: "Registration")
        let before = comparisonLabel(in: app)
        app.terminate()
        XCTAssertTrue(app.wait(for: .notRunning, timeout: 15))
        app.launch()
        assertProfileHome(app, stage: "Reopening")
        let after = comparisonLabel(in: app)
        // Check the on-screen fingerprint without printing either value.
        XCTAssertTrue(!before.isEmpty && before == after, "The saved contact comparison changed")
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
        let comparison = web.descendants(matching: .any).matching(NSPredicate(
            format: "label MATCHES %@", "[0-9A-F]{4}( [0-9A-F]{4}){4}"
        )).firstMatch
        guard comparison.waitForExistence(timeout: 8) else {
            XCTFail("No comparison code was shown")
            return ""
        }
        return comparison.label
    }

    @MainActor
    private func assertProfileHome(_ app: XCUIApplication, stage: String) {
        let web = app.webViews.firstMatch
        let invite = web.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Invite someone")).firstMatch
        guard invite.waitForExistence(timeout: 30) else {
            // Return only a known category, never a hierarchy or screen contents.
            let labels = web.descendants(matching: .any).allElementsBoundByIndex.map { $0.label }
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
            let reason = signs.first { sign in labels.contains { $0.contains(sign.0) } }?.1 ?? "no known screen"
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
