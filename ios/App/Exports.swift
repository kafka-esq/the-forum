import UIKit
import WebKit

/// Only the bundled page's approved blob downloads reach this delegate.
/// WebKit writes one temporary file. The Files picker copies it to the
/// user's destination. Neither the recovery key nor a path crosses a bridge.
@MainActor
final class Exports: NSObject, WKDownloadDelegate, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
    private weak var presenter: UIViewController?
    #if targetEnvironment(simulator)
    private var abandonedExports = 0
    #endif
    private var current: WKDownload?
    private var staged: URL?
    private weak var picker: UIDocumentPickerViewController?
    private static let maxBytes: Int64 = 16 * 1024 * 1024
    private static let prefix = "ForumExport-"

    // Clean up after a killed process, once even if another scene opens.
    private static let sweep: Void = {
        let files = FileManager.default
        guard let entries = try? files.contentsOfDirectory(
            at: files.temporaryDirectory, includingPropertiesForKeys: nil
        ) else { return }
        for url in entries where url.lastPathComponent.hasPrefix(prefix) {
            let suffix = String(url.lastPathComponent.dropFirst(prefix.count))
            if UUID(uuidString: suffix) != nil { try? files.removeItem(at: url) }
        }
    }()

    init(presenter: UIViewController) {
        self.presenter = presenter
        super.init()
        _ = Self.sweep
    }

    // Keep simulator diagnostics to an allowlisted stage. No URL, data,
    // filename, key or UI hierarchy goes to the workflow log.
    func stage(_ name: String) {
        #if targetEnvironment(simulator)
        if ProcessInfo.processInfo.arguments.contains("--forum-export-check") {
            let web = presenter?.viewIfLoaded?.subviews.first(where: { $0 is WKWebView })
            web?.accessibilityIdentifier = "forum-export-" + name
        }
        #endif
    }

    func accept(_ download: WKDownload, from action: WKNavigationAction) {
        stage("handoff")
        // The original request may be absent. Validate the exact download
        // action again, and reject any supplied request that disagrees.
        guard let url = action.request.url, url.scheme == "blob",
              action.shouldPerformDownload, action.sourceFrame.isMainFrame,
              download.originalRequest.map({ $0.url == url }) ?? true else {
            download.cancel(nil)
            reportFailure()
            return
        }
        guard current == nil, staged == nil, picker == nil else {
            download.cancel(nil)
            reportFailure()
            return
        }
        stage("accepted")
        current = download
        download.delegate = self
    }

    // Keep the web filename out of the path until its entire, single
    // component matches the app's ordinary export formats.
    static func allowedName(_ name: String) -> Bool {
        name.utf8.count <= 100 &&
        name.range(of: #"\A[A-Za-z0-9][A-Za-z0-9 _-]*\.(txt|json|forum)\z"#,
                   options: .regularExpression) != nil
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String,
                  completionHandler: @escaping @MainActor @Sendable (URL?) -> Void) {
        guard download === current else { completionHandler(nil); return }
        stage("destination")
        guard response.expectedContentLength <= Self.maxBytes else {
            completionHandler(nil)
            fail(download, tooLarge: true)
            return
        }
        stage("filename")
        guard staged == nil, Self.allowedName(suggestedFilename) else {
            completionHandler(nil)
            fail(download)
            return
        }
        let files = FileManager.default
        stage("staging")
        let folder = files.temporaryDirectory.appendingPathComponent(
            Self.prefix + UUID().uuidString, isDirectory: true)
        do {
            try files.createDirectory(at: folder, withIntermediateDirectories: false,
                                      attributes: [.protectionKey: FileProtectionType.complete])
            let destination = folder.appendingPathComponent(suggestedFilename, isDirectory: false)
            stage("writing")
            staged = destination
            completionHandler(destination)
        } catch {
            completionHandler(nil)
            fail(download)
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard download === current else { return }
        stage("written")
        guard let file = staged, let presenter, presenter.viewIfLoaded?.window != nil,
              presenter.presentedViewController == nil,
              let info = try? file.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]),
              info.isRegularFile == true, let count = info.fileSize,
              count > 0 else {
            fail(download)
            return
        }
        guard Int64(count) <= Self.maxBytes else {
            fail(download, tooLarge: true)
            return
        }
        current = nil
        let panel = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
        panel.delegate = self
        // Allow the usual sheet gesture only if we can observe the result.
        // Don't replace a presentation delegate owned by the system.
        if let presentation = panel.presentationController, presentation.delegate == nil {
            presentation.delegate = self
            panel.isModalInPresentation = false
        } else {
            panel.isModalInPresentation = true
        }
        picker = panel
        stage("presenting")
        presenter.present(panel, animated: true) { [weak self, weak panel] in
            guard let self, let panel, panel === self.picker else { return }
            self.stage(panel.isModalInPresentation ? "presented-locked" : "presented")
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        fail(download)
    }

    func documentPicker(_ controller: UIDocumentPickerViewController,
                        didPickDocumentsAt urls: [URL]) {
        guard controller === picker else { return }
        clear()
        stage("saved")
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        abandon(controller, reason: "cancelled")
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        guard let controller = picker,
              presentationController.presentedViewController === controller else { return }
        abandon(controller, reason: "dismissed")
    }

    private func abandon(_ controller: UIDocumentPickerViewController, reason: String) {
        // UIKit can report both callbacks. Ignore repeats and old pickers.
        guard controller === picker else { return }
        #if targetEnvironment(simulator)
        let folder = staged?.deletingLastPathComponent()
        #endif
        clear()
        #if targetEnvironment(simulator)
        guard let folder, !FileManager.default.fileExists(atPath: folder.path) else {
            stage("cleanup-failed")
            return
        }
        abandonedExports += 1
        stage("\(reason)-\(abandonedExports)")
        #endif
    }

    private func fail(_ download: WKDownload, tooLarge: Bool = false) {
        guard download === current else { return }
        clear()
        reportFailure(tooLarge: tooLarge)
    }

    private func clear() {
        current = nil
        picker = nil
        if let file = staged {
            try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
            staged = nil
        }
    }

    private func reportFailure(tooLarge: Bool = false) {
        guard let presenter, presenter.viewIfLoaded?.window != nil,
              presenter.presentedViewController == nil else { return }
        let reason = tooLarge ? "This app can save a file up to 16 MiB. Keep your original profile."
                              : "Check the space on this iPhone and try again."
        let notice = UIAlertController(title: "Couldn’t save the file",
                                       message: reason,
                                       preferredStyle: .alert)
        notice.addAction(UIAlertAction(title: "OK", style: .default))
        presenter.present(notice, animated: true)
    }
}
