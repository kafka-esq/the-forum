import XCTest

// Run on a fresh, disposable iPhone simulator. No reset, test-only app
// hooks, contact cards, credentials or external services are needed.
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
        if submit.isHittable {
            submit.tap()
        } else {
            // Return submits the same form when the keyboard covers Continue.
            nickname.typeText("\n")
        }

        assertProfileHome(app)
        app.terminate()
        XCTAssertTrue(app.wait(for: .notRunning, timeout: 15))
        app.launch()
        assertProfileHome(app)
    }

    @MainActor
    private func assertProfileHome(_ app: XCUIApplication) {
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.buttons["Invite someone"].waitForExistence(timeout: 30),
                      "The invitation screen did not open")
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
