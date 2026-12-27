import UIKit
import WebKit

@main
final class ForumApp: UIResponder, UIApplicationDelegate {}

final class ForumScene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var cover: UIView?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = ForumViewController()
        self.window = window
        window.makeKeyAndVisible()
    }

    // Keep messages, codes and recovery screens out of app switcher snapshots.
    func sceneWillResignActive(_ scene: UIScene) {
        guard let window, cover == nil else { return }
        let view = UIView(frame: window.bounds)
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.backgroundColor = .systemBackground
        view.accessibilityViewIsModal = true
        let label = UILabel(frame: view.bounds)
        label.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        label.font = .preferredFont(forTextStyle: .title1)
        label.text = "The Forum"
        label.textAlignment = .center
        view.addSubview(label)
        window.addSubview(view)
        cover = view
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        cover?.removeFromSuperview()
        cover = nil
    }
}

final class ForumViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let entry = Bundle.main.url(forResource: "Common-Room-Client", withExtension: "html")
    private lazy var exports = Exports(presenter: self)
    private var web: WKWebView!
    private var failed = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        if let asset = Bundle.main.url(forResource: "Phone", withExtension: "js"),
           let script = try? String(contentsOf: asset, encoding: .utf8) {
            config.userContentController.addUserScript(WKUserScript(
                source: script, injectionTime: .atDocumentEnd,
                forMainFrameOnly: true, in: .defaultClient))
        }
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: safe.topAnchor),
            web.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
            web.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor)
        ])
        _ = exports
        reopen()
    }

    private func reopen() {
        failed = false
        guard let entry else { showRecovery(); return }
        web.loadFileURL(entry, allowingReadAccessTo: entry)
    }

    private func showRecovery() {
        failed = true
        guard view.window != nil, presentedViewController == nil else { return }
        let alert = UIAlertController(title: "Reopen The Forum?",
            message: "The view closed. Check your last message before sending it again. An unfinished draft may be missing.",
            preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Reopen", style: .default) { [weak self] _ in self?.reopen() })
        present(alert, animated: true)
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if failed { showRecovery() }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { showRecovery() }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                 withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { showRecovery() }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { showRecovery() }
    }

    // Only the bundled entry document is allowed in this view. No local
    // server, common cookie jar with Safari or inbound URL scheme.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if action.targetFrame?.isMainFrame == true, url == entry {
            decisionHandler(.allow)
            return
        }
        if url.scheme == "blob" { exports.stage("navigation") }
        if action.shouldPerformDownload && url.scheme == "blob" &&
            action.sourceFrame.isMainFrame && webView.url == entry {
            exports.stage("approved")
            decisionHandler(.download)
            return
        }
        decisionHandler(.cancel)
        guard action.navigationType == .linkActivated, action.sourceFrame.isMainFrame,
              webView.url == entry, url.user == nil, url.password == nil,
              (url.scheme == "https" && url.host != nil) || url.scheme == "mailto" else { return }
        UIApplication.shared.open(url)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction,
                 didBecome download: WKDownload) {
        guard webView.url == entry else { download.cancel(nil); return }
        exports.accept(download, from: navigationAction)
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(frame.isMainFrame && webView.url == entry && type == .camera ? .prompt : .deny)
    }
}
