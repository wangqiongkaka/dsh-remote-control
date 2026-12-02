import AVFoundation
import UIKit
import VisionKit
import WebKit

/// UserDefaults key of the paired DSH Web origin; launching with `-origin <url>` overrides it.
private let originKey = "origin"
/// UserDefaults key of every computer paired in the app: `[{origin, name}]`, the current one included.
private let machinesKey = "machines"

/// A paired computer as the switcher names it.
struct Machine: Equatable {
  let origin: URL
  let name: String
}

private final class RemoteWebView: WKWebView {
  // The page owns its composer; WebKit's form-navigation toolbar only consumes keyboard space.
  override var inputAccessoryView: UIView? { nil }
}

/// The page's drawer swipes ask for a light tap as they cross their release point (sidebar-swipe.ts).
private final class Haptics: NSObject, WKScriptMessageHandler {
  private let generator = UIImpactFeedbackGenerator(style: .light)

  override init() {
    super.init()
    generator.prepare()
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    if message.frameInfo.isMainFrame {
      generator.impactOccurred()
      generator.prepare()
    }
  }
}

/// A page script channel answered by a closure, main frame only.
private final class ScriptChannel: NSObject, WKScriptMessageHandler {
  private let receive: (WKScriptMessage) -> Void

  init(_ receive: @escaping (WKScriptMessage) -> Void) { self.receive = receive }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    if message.frameInfo.isMainFrame { receive(message) }
  }
}

/// DSH Web full screen, signed in with the cookie the pairing link leaves in the default data store.
final class RemoteViewController: UIViewController {
  private let webView = RemoteWebView(frame: .zero, configuration: {
    let configuration = WKWebViewConfiguration()
    // Same engine as Safari, so identify as Safari: DSH enables its WebKit textarea repair by user agent.
    configuration.applicationNameForUserAgent = "Version/\(UIDevice.current.systemVersion) Mobile/15E148 Safari/604.1"
    configuration.userContentController.add(Haptics(), name: "haptic")
    return configuration
  }())
  /// Whether the switcher is worth offering where the page cannot load.
  private var others: [Machine] { machines.filter { origin == nil || !sameOrigin($0.origin, origin!) } }
  private let panel = UIStackView()
  private let startup = StartupView()
  private let notice = UILabel()
  private let actions = UIStackView()
  private lazy var failure = ConnectionFailureView(
    retry: UIAction { [weak self] _ in self?.retry() },
    scan: DataScannerViewController.isSupported ? UIAction { [weak self] _ in self?.scan() } : nil,
    paste: UIAction { [weak self] _ in self?.paste() },
    switchMachine: UIAction { [weak self] action in self?.chooseMachine(from: action.sender as? UIView) })
  private var downloads: [WKDownload: URL] = [:]
  /// The page that failed, so 重试 repeats it (an unused pairing link included) rather than going home.
  private var failed: URL?
  /// Sessions tapped in notifications, waiting for DSH Web to finish loading.
  private var tappedSessions: [String] = []
  private var origin: URL? {
    get { UserDefaults.standard.string(forKey: originKey).flatMap(URL.init(string:)) }
    set { UserDefaults.standard.set(newValue?.absoluteString, forKey: originKey) }
  }
  /// Every paired computer; an app paired before the switcher existed lists its one computer.
  private var machines: [Machine] {
    get {
      let stored = (UserDefaults.standard.array(forKey: machinesKey) as? [[String: String]] ?? []).compactMap { entry in
        entry["origin"].flatMap(machineOrigin).map { Machine(origin: $0, name: entry["name"] ?? $0.host ?? "") }
      }
      if stored.isEmpty, let origin { return [Machine(origin: origin, name: address(origin))] }
      return stored
    }
    set {
      UserDefaults.standard.set(newValue.map { ["origin": $0.origin.absoluteString, "name": $0.name] }, forKey: machinesKey)
    }
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground
    // WebKit otherwise paints an empty remote page white while its first response is pending.
    webView.isOpaque = false
    webView.backgroundColor = .clear
    webView.scrollView.backgroundColor = .clear
    webView.underPageBackgroundColor = .clear
    webView.navigationDelegate = self
    webView.uiDelegate = self
    // The page's computer switcher (MachineSwitcher.tsx) reports the computers it lists and asks to add one.
    let scripts = webView.configuration.userContentController
    scripts.add(ScriptChannel { [weak self] in self?.listed($0) }, name: "machines")
    scripts.add(ScriptChannel { [weak self] _ in self?.addMachine() }, name: "addMachine")
    // The page pads itself with env(safe-area-inset-*) and owns edge swipes for its sidebars.
    webView.scrollView.contentInsetAdjustmentBehavior = .never
    webView.allowsBackForwardNavigationGestures = false
    #if DEBUG
    webView.isInspectable = true
    #endif
    webView.frame = view.bounds
    webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(webView)
    startup.frame = view.bounds
    startup.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(startup)

    notice.numberOfLines = 0
    notice.textAlignment = .center
    notice.font = .preferredFont(forTextStyle: .body)
    notice.adjustsFontForContentSizeCategory = true
    actions.spacing = 12
    actions.distribution = .fillEqually
    panel.axis = .vertical
    panel.spacing = 16
    panel.addArrangedSubview(notice)
    panel.addArrangedSubview(actions)
    panel.isLayoutMarginsRelativeArrangement = true
    panel.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 20, leading: 20, bottom: 20, trailing: 20)
    panel.backgroundColor = .secondarySystemBackground
    panel.layer.cornerRadius = 16
    panel.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(panel)
    let guide = view.safeAreaLayoutGuide
    NSLayoutConstraint.activate([
      panel.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 16),
      panel.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -16),
      panel.bottomAnchor.constraint(equalTo: guide.bottomAnchor, constant: -16),
    ])
    failure.frame = view.bounds
    failure.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(failure)

    if origin == nil {
      showPanel("在电脑的 DSH 里点击左侧栏底部的手机图标，扫描二维码完成配对。\n配对后，之前配对的手机浏览器会断开。")
    } else {
      open()
    }
  }

  private func open() {
    guard let origin else { return }
    webView.isOpaque = false
    panel.isHidden = true
    failure.isHidden = true
    startup.start()
    webView.load(URLRequest(url: origin))
  }

  /// A notification link: open its Session in DSH Web (the plugin's client reads the queue), on the
  /// computer it came from when that computer is paired here.
  func openLink(_ url: URL) {
    guard let id = sessionLinkId(url) else { return }
    tappedSessions.append(id)
    if let from = sessionLinkOrigin(url).flatMap(known), origin.map({ !sameOrigin(from, $0) }) ?? true {
      origin = from
      failed = nil
      open()
      return
    }
    openTappedSessions()
  }

  /// The paired computer serving `url`, if any.
  private func known(_ url: URL) -> URL? {
    machines.first { sameOrigin($0.origin, url) }?.origin
  }

  /// `host[:port]`, the name a computer has until its page reports one.
  private func address(_ origin: URL) -> String {
    (origin.host ?? "") + (origin.port.map { ":\($0)" } ?? "")
  }

  /// The page's list replaces this host's entries; computers on other hosts are not the page's to drop.
  private func listed(_ message: WKScriptMessage) {
    guard let entries = message.body as? [[String: Any]] else { return }
    let host = message.frameInfo.securityOrigin.host
    let reported = entries.compactMap { entry -> Machine? in
      guard let origin = (entry["origin"] as? String).flatMap(machineOrigin), origin.host == host,
            let name = entry["name"] as? String, !name.isEmpty, name.count <= 32 else { return nil }
      return Machine(origin: origin, name: name)
    }
    guard !reported.isEmpty else { return }
    machines = machines.filter { $0.origin.host != host } + reported
  }

  /// Pair one more computer from the page's switcher.
  private func addMachine() {
    if DataScannerViewController.isSupported { scan() } else { paste() }
  }

  /// Offer the other paired computers where the current one cannot load.
  private func chooseMachine(from source: UIView?) {
    let sheet = UIAlertController(title: "切换电脑", message: nil, preferredStyle: .actionSheet)
    for machine in others {
      sheet.addAction(UIAlertAction(title: "\(machine.name)（\(address(machine.origin))）", style: .default) { [weak self] _ in
        self?.origin = machine.origin
        self?.failed = nil
        self?.open()
      })
    }
    sheet.addAction(UIAlertAction(title: "取消", style: .cancel))
    sheet.popoverPresentationController?.sourceView = source ?? view
    if source == nil { sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.maxY, width: 0, height: 0) }
    present(sheet, animated: true)
  }

  private func openTappedSessions() {
    guard !tappedSessions.isEmpty, webView.url != nil, !webView.isLoading,
          let ids = try? JSONEncoder().encode(tappedSessions), let json = String(data: ids, encoding: .utf8)
    else { return }
    tappedSessions = []
    webView.evaluateJavaScript(
      "(window.__dshRemoteOpen ??= []).push(...\(json)); dispatchEvent(new Event('dsh-remote-open'))")
  }

  private func retry() {
    guard let url = failed ?? origin else { return }
    failed = nil
    webView.isOpaque = false
    panel.isHidden = true
    failure.isHidden = true
    startup.start()
    webView.load(URLRequest(url: url))
  }

  private func pair(_ link: String) {
    let link = link.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let origin = pairingOrigin(link), let url = URL(string: link) else {
      alert("不是配对链接", "请使用电脑远程控制弹窗里的二维码或链接。")
      return
    }
    // Pairing adds a computer; the ones paired before stay a switch away.
    if known(origin) == nil { machines.append(Machine(origin: origin, name: address(origin))) }
    self.origin = origin
    webView.isOpaque = false
    panel.isHidden = true
    failure.isHidden = true
    startup.start()
    webView.load(URLRequest(url: url))
  }

  /// The way back to pairing; `message` is nil when the page already explains what happened.
  private func showPanel(_ message: String?, retry: Bool = false) {
    startup.finish(animated: false)
    if retry {
      panel.isHidden = true
      failure.show(message ?? "连接失败", canSwitch: !others.isEmpty)
      return
    }
    failure.isHidden = true
    notice.text = message
    notice.isHidden = message == nil
    actions.arrangedSubviews.forEach { $0.removeFromSuperview() }
    if DataScannerViewController.isSupported {
      actions.addArrangedSubview(button("扫码配对") { [weak self] in self?.scan() })
    }
    actions.addArrangedSubview(button("粘贴链接") { [weak self] in self?.paste() })
    panel.isHidden = false
  }

  private func button(_ title: String, _ action: @escaping () -> Void) -> UIButton {
    UIButton(configuration: .filled(), primaryAction: UIAction(title: title) { _ in action() })
  }

  private func alert(_ title: String, _ message: String) {
    let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
    alert.addAction(UIAlertAction(title: "好", style: .default))
    present(alert, animated: true)
  }

  private func scan() {
    AVCaptureDevice.requestAccess(for: .video) { granted in
      DispatchQueue.main.async { [weak self] in
        guard let self else { return }
        guard granted, DataScannerViewController.isAvailable else {
          self.alert("无法使用相机", "请在系统设置里允许使用相机，或改用「粘贴链接」。")
          return
        }
        let scanner = DataScannerViewController(
          recognizedDataTypes: [.barcode(symbologies: [.qr])], isHighlightingEnabled: true)
        scanner.delegate = self
        scanner.navigationItem.title = "扫描电脑上的配对二维码"
        scanner.navigationItem.leftBarButtonItem = UIBarButtonItem(
          systemItem: .cancel, primaryAction: UIAction { [weak self] _ in self?.dismiss(animated: true) })
        self.present(UINavigationController(rootViewController: scanner), animated: true) {
          try? scanner.startScanning()
        }
      }
    }
  }

  private func paste() {
    let prompt = UIAlertController(
      title: "粘贴配对链接", message: "在电脑的远程控制弹窗里复制链接，粘贴到这里。", preferredStyle: .alert)
    prompt.addTextField {
      $0.placeholder = "https://…/?pair=…"
      $0.keyboardType = .URL
      $0.autocapitalizationType = .none
      $0.autocorrectionType = .no
    }
    prompt.addAction(UIAlertAction(title: "取消", style: .cancel))
    prompt.addAction(UIAlertAction(title: "配对", style: .default) { [weak self, weak prompt] _ in
      self?.pair(prompt?.textFields?.first?.text ?? "")
    })
    present(prompt, animated: true)
  }
}

extension RemoteViewController: DataScannerViewControllerDelegate {
  func dataScanner(_ scanner: DataScannerViewController, didAdd added: [RecognizedItem], allItems: [RecognizedItem]) {
    for case .barcode(let code) in added {
      guard let link = code.payloadStringValue, pairingOrigin(link) != nil else { continue }
      scanner.stopScanning()
      dismiss(animated: true) { self.pair(link) }
      return
    }
  }
}

extension RemoteViewController: WKNavigationDelegate {
  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
               decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    if action.shouldPerformDownload { return decisionHandler(.download) }
    // The page's switcher moves to another paired computer, which becomes the one the app reopens.
    if action.targetFrame?.isMainFrame == true, let url = action.request.url, let origin, !sameOrigin(url, origin),
       let machine = known(url) {
      self.origin = machine
      return decisionHandler(.allow)
    }
    // Without an address bar, leaving DSH would strand the app: other sites open in their own app.
    if action.targetFrame?.isMainFrame == true, let url = action.request.url, let origin,
       !sameOrigin(url, origin), !["about", "blob", "data"].contains(url.scheme ?? "") {
      startup.finish(animated: false)
      UIApplication.shared.open(url)
      return decisionHandler(.cancel)
    }
    decisionHandler(.allow)
  }

  func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
               decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
    if response.isForMainFrame {
      // The proxy marks refused pages; their text already says why, so only offer the way out.
      let refused = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "x-dsh-remote-control") != nil
      let status = (response.response as? HTTPURLResponse)?.statusCode ?? 200
      if refused {
        showPanel(nil)
      } else if status >= 500 {
        // The server's reverse proxy answers with an empty page while DSH or its tunnel is down.
        failed = response.response.url
        showPanel("HTTP \(status)", retry: true)
      } else {
        panel.isHidden = true
        failure.isHidden = true
      }
    }
    decisionHandler(response.canShowMIMEType ? .allow : .download)
  }

  func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
    startup.opening()
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    // Once the page paints its own background, switch back to opaque compositing to avoid full-screen alpha blending.
    webView.isOpaque = true
    startup.finish()
    openTappedSessions()
  }

  func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
    startup.finish(animated: false)
    download.delegate = self
  }

  func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
    startup.finish(animated: false)
    download.delegate = self
  }

  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    let error = error as NSError
    // Cancelled loads and loads turned into downloads are not connection failures.
    if error.domain == NSURLErrorDomain && error.code == NSURLErrorCancelled || error.domain == "WebKitErrorDomain" {
      return
    }
    failed = error.userInfo[NSURLErrorFailingURLErrorKey] as? URL
    showPanel(error.localizedDescription, retry: true)
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    if webView.url == nil { open() } else { webView.reload() }
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    self.webView(webView, didFailProvisionalNavigation: navigation, withError: error)
  }
}

extension RemoteViewController: WKUIDelegate {
  /// DSH opens outside links with `window.open(url, '_blank', 'noopener')`.
  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
               for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    guard let url = action.request.url else { return nil }
    if let origin, sameOrigin(url, origin) { webView.load(action.request) } else { UIApplication.shared.open(url) }
    return nil
  }

  /// Voice input; iOS still asks the user once for the app's microphone.
  func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
               initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
               decisionHandler: @escaping (WKPermissionDecision) -> Void) {
    decisionHandler(frame.isMainFrame && origin.host == self.origin?.host ? .grant : .prompt)
  }
}

extension RemoteViewController: WKDownloadDelegate {
  func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                completionHandler: @escaping (URL?) -> Void) {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let file = folder.appendingPathComponent(suggestedFilename)
    downloads[download] = file
    completionHandler(file)
  }

  /// Hand the file to the share sheet: Save to Files, AirDrop or another app.
  func downloadDidFinish(_ download: WKDownload) {
    guard let file = downloads.removeValue(forKey: download) else { return }
    let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
    share.popoverPresentationController?.sourceView = view
    present(share, animated: true)
  }

  func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
    downloads.removeValue(forKey: download)
    alert("下载失败", error.localizedDescription)
  }
}
