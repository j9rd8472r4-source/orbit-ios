import UIKit
import WebKit
import SwiftUI

// Umbra's browser window: address bar on top, the page (or home) in the middle, the toolbar at the bottom.
final class BrowserViewController: UIViewController {
    private(set) var tabs: [Tab] = []
    private(set) var current: Tab?
    private var downloadDestinations: [ObjectIdentifier: URL] = [:]
    private var ready = false

    // chrome
    private let topBar = UIView()
    private let topLine = UIView()
    private let addressBox = UIView()
    private let addressField = UITextField()
    private let addressIcon = UIImageView()
    private let shieldButton = UIButton(type: .system)
    private let reloadButton = UIButton(type: .system)
    private let cancelButton = UIButton(type: .system)
    private let progress = UIProgressView(progressViewStyle: .bar)
    private let content = UIView()
    private let homeView = HomeView()
    private let bottomBar = UIView()
    private let backButton = UIButton(type: .system)
    private let forwardButton = UIButton(type: .system)
    private let homeButton = UIButton(type: .system)
    private let tabsButton = UIButton(type: .system)
    private let menuButton = UIButton(type: .system)
    private let notice = NoticeBar()
    private var addressTrailing: NSLayoutConstraint?

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Palette.ink
        buildChrome()
        wireHome()
        NotificationCenter.default.addObserver(self, selector: #selector(storeChanged), name: .umbraStoreChanged, object: nil)
        Protection.prepare { [weak self] in
            self?.ready = true
            self?.restoreTabs()
        }
    }

    @objc private func storeChanged() { updateUI() }

    // MARK: layout

    private func symbol(_ name: String, _ size: CGFloat = 19) -> UIImage? {
        UIImage(systemName: name, withConfiguration: UIImage.SymbolConfiguration(pointSize: size, weight: .medium))
    }

    private func buildChrome() {
        [topBar, content, bottomBar, progress, notice].forEach {
            $0.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview($0)
        }
        topBar.backgroundColor = Palette.panel
        bottomBar.backgroundColor = Palette.panel
        content.backgroundColor = Palette.ink
        content.clipsToBounds = true

        // top row: shield · address · reload
        [topLine, shieldButton, addressBox, cancelButton].forEach {
            $0.translatesAutoresizingMaskIntoConstraints = false
            topBar.addSubview($0)
        }
        topLine.backgroundColor = Palette.line
        shieldButton.setImage(symbol("checkmark.shield.fill", 18), for: .normal)
        shieldButton.showsMenuAsPrimaryAction = true
        shieldButton.accessibilityLabel = "Site protection"

        addressBox.backgroundColor = Palette.panel2
        addressBox.layer.cornerRadius = 12
        addressBox.layer.borderWidth = 1
        addressBox.layer.borderColor = Palette.line.cgColor
        [addressIcon, addressField, reloadButton].forEach {
            $0.translatesAutoresizingMaskIntoConstraints = false
            addressBox.addSubview($0)
        }
        addressIcon.contentMode = .scaleAspectFit
        addressIcon.tintColor = Palette.sub
        addressField.font = .systemFont(ofSize: 16, weight: .medium)
        addressField.textColor = Palette.bone
        addressField.keyboardType = .webSearch
        addressField.returnKeyType = .go
        addressField.autocapitalizationType = .none
        addressField.autocorrectionType = .no
        addressField.spellCheckingType = .no
        addressField.clearButtonMode = .whileEditing
        addressField.textAlignment = .center
        addressField.delegate = self
        addressField.attributedPlaceholder = NSAttributedString(string: "Search or enter address", attributes: [.foregroundColor: Palette.dim])
        reloadButton.setImage(symbol("arrow.clockwise", 15), for: .normal)
        reloadButton.tintColor = Palette.sub
        reloadButton.addAction(UIAction { [weak self] _ in self?.reloadOrStop() }, for: .touchUpInside)

        cancelButton.setTitle("Cancel", for: .normal)
        cancelButton.titleLabel?.font = .systemFont(ofSize: 16, weight: .medium)
        cancelButton.isHidden = true
        cancelButton.addAction(UIAction { [weak self] _ in self?.addressField.resignFirstResponder() }, for: .touchUpInside)

        let trailing = addressBox.trailingAnchor.constraint(equalTo: topBar.safeAreaLayoutGuide.trailingAnchor, constant: -12)
        addressTrailing = trailing
        NSLayoutConstraint.activate([
            topBar.topAnchor.constraint(equalTo: view.topAnchor),
            topBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            topBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),

            addressBox.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 6),
            addressBox.heightAnchor.constraint(equalToConstant: 42),
            addressBox.bottomAnchor.constraint(equalTo: topBar.bottomAnchor, constant: -8),
            addressBox.leadingAnchor.constraint(equalTo: shieldButton.trailingAnchor, constant: 4),
            trailing,

            shieldButton.leadingAnchor.constraint(equalTo: topBar.safeAreaLayoutGuide.leadingAnchor, constant: 6),
            shieldButton.centerYAnchor.constraint(equalTo: addressBox.centerYAnchor),
            shieldButton.widthAnchor.constraint(equalToConstant: 40),
            shieldButton.heightAnchor.constraint(equalToConstant: 42),

            cancelButton.centerYAnchor.constraint(equalTo: addressBox.centerYAnchor),
            cancelButton.trailingAnchor.constraint(equalTo: topBar.safeAreaLayoutGuide.trailingAnchor, constant: -12),

            addressIcon.leadingAnchor.constraint(equalTo: addressBox.leadingAnchor, constant: 12),
            addressIcon.centerYAnchor.constraint(equalTo: addressBox.centerYAnchor),
            addressIcon.widthAnchor.constraint(equalToConstant: 15),
            addressIcon.heightAnchor.constraint(equalToConstant: 15),
            addressField.leadingAnchor.constraint(equalTo: addressIcon.trailingAnchor, constant: 6),
            addressField.trailingAnchor.constraint(equalTo: reloadButton.leadingAnchor, constant: -2),
            addressField.topAnchor.constraint(equalTo: addressBox.topAnchor),
            addressField.bottomAnchor.constraint(equalTo: addressBox.bottomAnchor),
            reloadButton.trailingAnchor.constraint(equalTo: addressBox.trailingAnchor, constant: -4),
            reloadButton.centerYAnchor.constraint(equalTo: addressBox.centerYAnchor),
            reloadButton.widthAnchor.constraint(equalToConstant: 34),
            reloadButton.heightAnchor.constraint(equalToConstant: 34),

            topLine.leadingAnchor.constraint(equalTo: topBar.leadingAnchor),
            topLine.trailingAnchor.constraint(equalTo: topBar.trailingAnchor),
            topLine.bottomAnchor.constraint(equalTo: topBar.bottomAnchor),
            topLine.heightAnchor.constraint(equalToConstant: 1),

            progress.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            progress.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            progress.topAnchor.constraint(equalTo: topBar.bottomAnchor),
            progress.heightAnchor.constraint(equalToConstant: 2),

            content.topAnchor.constraint(equalTo: topBar.bottomAnchor),
            content.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            content.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            content.bottomAnchor.constraint(equalTo: bottomBar.topAnchor),

            bottomBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bottomBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bottomBar.bottomAnchor.constraint(equalTo: view.bottomAnchor),

            notice.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 10),
            notice.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -10),
            notice.bottomAnchor.constraint(equalTo: bottomBar.topAnchor, constant: -10),
        ])

        // bottom toolbar
        let bottomLine = UIView()
        bottomLine.backgroundColor = Palette.line
        bottomLine.translatesAutoresizingMaskIntoConstraints = false
        bottomBar.addSubview(bottomLine)
        let buttons = [backButton, forwardButton, homeButton, tabsButton, menuButton]
        let names = ["chevron.backward", "chevron.forward", "house", "square.on.square", "ellipsis.circle"]
        let labels = ["Back", "Forward", "Home", "Tabs", "Menu"]
        for (i, b) in buttons.enumerated() {
            b.setImage(symbol(names[i]), for: .normal)
            b.accessibilityLabel = labels[i]
        }
        let stack = UIStackView(arrangedSubviews: buttons)
        stack.axis = .horizontal
        stack.distribution = .fillEqually
        stack.translatesAutoresizingMaskIntoConstraints = false
        bottomBar.addSubview(stack)
        NSLayoutConstraint.activate([
            bottomLine.topAnchor.constraint(equalTo: bottomBar.topAnchor),
            bottomLine.leadingAnchor.constraint(equalTo: bottomBar.leadingAnchor),
            bottomLine.trailingAnchor.constraint(equalTo: bottomBar.trailingAnchor),
            bottomLine.heightAnchor.constraint(equalToConstant: 1),
            stack.topAnchor.constraint(equalTo: bottomBar.topAnchor, constant: 2),
            stack.leadingAnchor.constraint(equalTo: bottomBar.safeAreaLayoutGuide.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: bottomBar.safeAreaLayoutGuide.trailingAnchor),
            stack.heightAnchor.constraint(equalToConstant: 48),
            stack.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
        ])
        backButton.addAction(UIAction { [weak self] _ in self?.goBack() }, for: .touchUpInside)
        forwardButton.addAction(UIAction { [weak self] _ in self?.goForward() }, for: .touchUpInside)
        homeButton.addAction(UIAction { [weak self] _ in self?.goHome() }, for: .touchUpInside)
        tabsButton.addAction(UIAction { [weak self] _ in self?.showTabs() }, for: .touchUpInside)
        menuButton.showsMenuAsPrimaryAction = true

        // tab-button long press: quick new tab / private tab / close
        tabsButton.menu = UIMenu(children: [
            UIAction(title: "New Tab", image: UIImage(systemName: "plus")) { [weak self] _ in self?.newTab(isPrivate: false) },
            UIAction(title: "New Private Tab", image: UIImage(systemName: "eyeglasses")) { [weak self] _ in self?.newTab(isPrivate: true) },
            UIAction(title: "Close This Tab", image: UIImage(systemName: "xmark"), attributes: .destructive) { [weak self] _ in
                if let t = self?.current { self?.closeTab(t) }
            },
        ])

        homeView.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(homeView)
        pin(homeView, to: content)
        view.bringSubviewToFront(progress)
        view.bringSubviewToFront(notice)
    }

    private func pin(_ v: UIView, to parent: UIView) {
        NSLayoutConstraint.activate([
            v.topAnchor.constraint(equalTo: parent.topAnchor),
            v.bottomAnchor.constraint(equalTo: parent.bottomAnchor),
            v.leadingAnchor.constraint(equalTo: parent.leadingAnchor),
            v.trailingAnchor.constraint(equalTo: parent.trailingAnchor),
        ])
    }

    private func wireHome() {
        homeView.onSubmit = { [weak self] text in self?.submit(text) }
        homeView.onOpen = { [weak self] url in self?.open(url) }
        homeView.onOpenInNewTab = { [weak self] url, priv in self?.newTab(isPrivate: priv, url: url) }
        homeView.onCustomize = { [weak self] in self?.showCustomize() }
        homeView.onAddShortcut = { [weak self] in self?.editShortcut(nil) }
        homeView.onEditShortcut = { [weak self] s in self?.editShortcut(s) }
    }

    // MARK: tabs

    private func makeConfiguration(isPrivate: Bool) -> WKWebViewConfiguration {
        let c = WKWebViewConfiguration()
        c.websiteDataStore = isPrivate ? Tab.privateStore : .default()
        c.allowsInlineMediaPlayback = true
        c.allowsPictureInPictureMediaPlayback = true
        c.allowsAirPlayForMediaPlayback = true
        c.mediaTypesRequiringUserActionForPlayback = []
        c.applicationNameForUserAgent = "Version/18.0 Mobile/15E148 Safari/604.1"
        c.preferences.javaScriptCanOpenWindowsAutomatically = false
        c.preferences.isFraudulentWebsiteWarningEnabled = true
        let ucc = WKUserContentController()
        ucc.addUserScript(WKUserScript(source: Protection.pageScript, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        ucc.add(WeakScriptHandler(self), name: Protection.tapHandlerName)
        if let list = Protection.ruleList { ucc.add(list) }
        c.userContentController = ucc
        return c
    }

    @discardableResult
    func newTab(isPrivate: Bool, url: URL? = nil, configuration: WKWebViewConfiguration? = nil,
                after: Tab? = nil, select: Bool = true) -> Tab {
        let config = configuration ?? makeConfiguration(isPrivate: isPrivate)
        let t = Tab(isPrivate: isPrivate, configuration: config)
        t.webView.navigationDelegate = self
        t.webView.uiDelegate = self
        let rc = UIRefreshControl()
        rc.tintColor = Palette.sub
        rc.addAction(UIAction { [weak t, weak rc] _ in
            t?.webView.reload()
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) { rc?.endRefreshing() }
        }, for: .valueChanged)
        t.webView.scrollView.refreshControl = rc
        observe(t)

        if let after = after, let i = tabs.firstIndex(where: { $0 === after }) {
            tabs.insert(t, at: i + 1)
        } else {
            tabs.append(t)
        }
        if configuration != nil { t.showingHome = false }
        if let url = url {
            t.showingHome = false
            if select {
                t.lastTap = Date()
                t.webView.load(URLRequest(url: url))
            } else {
                t.pendingURL = url
            }
        }
        if select { selectTab(t) } else { updateUI() }
        persistTabs()
        return t
    }

    private func observe(_ t: Tab) {
        let wv = t.webView
        let handler: (Tab?) -> Void = { [weak self] tab in
            guard let self = self, let tab = tab, tab === self.current else { return }
            self.updateUI()
        }
        t.observations = [
            wv.observe(\.title, options: []) { [weak t] _, _ in handler(t) },
            wv.observe(\.url, options: []) { [weak t] _, _ in handler(t) },
            wv.observe(\.estimatedProgress, options: []) { [weak t] _, _ in handler(t) },
            wv.observe(\.isLoading, options: []) { [weak t] _, _ in handler(t) },
            wv.observe(\.canGoBack, options: []) { [weak t] _, _ in handler(t) },
            wv.observe(\.canGoForward, options: []) { [weak t] _, _ in handler(t) },
        ]
    }

    func selectTab(_ t: Tab) {
        if let c = current, c !== t { c.webView.removeFromSuperview() }
        current = t
        if t.webView.superview !== content {
            t.webView.translatesAutoresizingMaskIntoConstraints = false
            content.insertSubview(t.webView, belowSubview: homeView)
            pin(t.webView, to: content)
        }
        if let p = t.pendingURL {
            t.pendingURL = nil
            t.lastTap = Date()
            t.webView.load(URLRequest(url: p))
        }
        homeView.isPrivate = t.isPrivate
        notice.hide()
        updateUI()
    }

    func closeTab(_ t: Tab) {
        guard let i = tabs.firstIndex(where: { $0 === t }) else { return }
        t.webView.stopLoading()
        t.observations.removeAll()
        t.webView.removeFromSuperview()
        tabs.remove(at: i)
        if t.isPrivate && !tabs.contains(where: { $0.isPrivate }) { Tab.resetPrivateStore() }
        if tabs.isEmpty {
            current = nil
            newTab(isPrivate: false)
        } else if current === t {
            current = nil
            selectTab(tabs[min(i, tabs.count - 1)])
        } else {
            updateUI()
        }
        persistTabs()
    }

    private func closeAll(privateOnly: Bool) {
        for t in tabs where !privateOnly || t.isPrivate {
            t.webView.stopLoading()
            t.observations.removeAll()
            t.webView.removeFromSuperview()
        }
        let wasCurrentClosed = current.map { !privateOnly || $0.isPrivate } ?? true
        tabs.removeAll { !privateOnly || $0.isPrivate }
        Tab.resetPrivateStore()
        if wasCurrentClosed { current = nil }
        if tabs.isEmpty { newTab(isPrivate: false) } else if current == nil { selectTab(tabs[tabs.count - 1]) }
        persistTabs()
    }

    func persistTabs() {
        guard ready else { return }
        let normal = tabs.filter { !$0.isPrivate }
        Store.shared.state.openTabs = normal.map { t in
            t.showingHome ? "" : (t.currentURL?.absoluteString ?? "")
        }
        if let c = current, let i = normal.firstIndex(where: { $0 === c }) { Store.shared.state.selectedTab = i }
    }

    private func restoreTabs() {
        let saved = Store.shared.state.openTabs
        for s in saved {
            if let u = URL(string: s), !s.isEmpty {
                newTab(isPrivate: false, url: u, select: false)
            } else {
                newTab(isPrivate: false, select: false)
            }
        }
        if tabs.isEmpty {
            newTab(isPrivate: false)
        } else {
            let i = min(max(0, Store.shared.state.selectedTab), tabs.count - 1)
            selectTab(tabs[i])
        }
    }

    private func tab(for webView: WKWebView) -> Tab? { tabs.first { $0.webView === webView } }

    // MARK: navigation

    func submit(_ text: String) {
        guard let url = Domain.resolve(text, engine: Store.shared.state.search) else { return }
        open(url)
    }

    func open(_ url: URL, in tab: Tab? = nil) {
        guard let t = tab ?? current else { newTab(isPrivate: false, url: url); return }
        t.showingHome = false
        t.pendingURL = nil
        t.lastTap = Date()
        t.webView.load(URLRequest(url: url))
        if t === current { updateUI() }
    }

    private func goBack() {
        guard let t = current, !t.showingHome else { return }
        if t.webView.canGoBack {
            t.lastTap = Date()
            t.webView.goBack()
        } else {
            t.showingHome = true
            updateUI()
        }
    }

    private func goForward() {
        guard let t = current else { return }
        if t.showingHome {
            if t.webView.url != nil { t.showingHome = false; updateUI() }
        } else if t.webView.canGoForward {
            t.lastTap = Date()
            t.webView.goForward()
        }
    }

    private func goHome() {
        guard let t = current else { return }
        t.showingHome = true
        updateUI()
        persistTabs()
    }

    private func reloadOrStop() {
        guard let t = current, !t.showingHome else { return }
        if t.webView.isLoading { t.webView.stopLoading() } else {
            t.lastTap = Date()
            if t.webView.url == nil, let p = t.pendingURL { t.webView.load(URLRequest(url: p)) } else { t.webView.reload() }
        }
    }

    // MARK: UI state

    func updateUI() {
        guard let t = current else { return }
        let wv = t.webView
        let accent = t.isPrivate ? Palette.privatePurple : Palette.accent
        let home = t.showingHome

        homeView.isHidden = !home
        wv.isHidden = home
        if home { content.bringSubviewToFront(homeView) }

        backButton.isEnabled = !home
        forwardButton.isEnabled = home ? (wv.url != nil) : wv.canGoForward
        [backButton, forwardButton, homeButton, tabsButton, menuButton, shieldButton].forEach { $0.tintColor = Palette.bone }

        let count = tabs.count
        tabsButton.setImage(symbol(count <= 50 ? "\(count).square" : "square.on.square"), for: .normal)

        if !addressField.isFirstResponder {
            addressField.text = home ? "" : Domain.display(t.currentURL)
        }
        let secure = wv.url?.scheme == "https" || wv.hasOnlySecureContent
        addressIcon.image = UIImage(systemName: t.isPrivate ? "eyeglasses" : (home ? "magnifyingglass" : (secure ? "lock.fill" : "exclamationmark.triangle")))
        addressIcon.tintColor = t.isPrivate ? Palette.privatePurple : (home || secure ? Palette.sub : UIColor.systemOrange)
        addressBox.layer.borderColor = (t.isPrivate ? Palette.privatePurple : Palette.line).cgColor
        addressBox.backgroundColor = t.isPrivate ? UIColor(hex: "#1a1526")! : Palette.panel2
        topLine.backgroundColor = t.isPrivate ? Palette.privatePurple : Palette.line
        addressField.tintColor = accent
        cancelButton.tintColor = accent

        reloadButton.isHidden = home || addressField.isFirstResponder
        reloadButton.setImage(symbol(wv.isLoading ? "xmark" : "arrow.clockwise", 15), for: .normal)

        progress.progressTintColor = accent
        progress.trackTintColor = .clear
        progress.isHidden = home || !wv.isLoading
        progress.setProgress(Float(max(0.05, wv.estimatedProgress)), animated: true)

        let site = Domain.registrable(wv.url?.host)
        let protectionOn = home || site.isEmpty || !Store.shared.rule(for: site).protectionOff
        shieldButton.setImage(symbol(protectionOn ? "checkmark.shield.fill" : "shield.slash", 18), for: .normal)
        shieldButton.tintColor = protectionOn ? accent : Palette.dim
        shieldButton.menu = shieldMenu(for: t)
        menuButton.menu = mainMenu(for: t)
    }

    // MARK: menus

    private func shieldMenu(for t: Tab) -> UIMenu {
        let site = Domain.registrable(t.webView.url?.host)
        guard !t.showingHome, !site.isEmpty else {
            return UIMenu(title: "Protection is on", children: [
                UIAction(title: "Blocking \(Protection.domainCount) ad & tracker networks", image: UIImage(systemName: "checkmark.shield"), attributes: .disabled) { _ in },
                UIAction(title: "Pop-ups and jumps you didn't tap for are held", image: UIImage(systemName: "hand.raised"), attributes: .disabled) { _ in },
            ])
        }
        let rule = Store.shared.rule(for: site)
        let stats = "This page: \(t.blockedPopups) pop-ups, \(t.blockedRedirects) jumps stopped, \(t.overlaysPassed) overlays passed"
        let toggle = UIAction(title: "Protection on \(site)", image: UIImage(systemName: "shield"), state: rule.protectionOff ? .off : .on) { [weak self] _ in
            Store.shared.updateRule(for: site) { $0.protectionOff.toggle() }
            t.lastTap = Date()
            t.webView.reload()
            self?.updateUI()
        }
        let popups = UIAction(title: "Always allow pop-ups here", image: UIImage(systemName: "macwindow.on.rectangle"), state: rule.allowPopups ? .on : .off) { _ in
            Store.shared.updateRule(for: site) { $0.allowPopups.toggle() }
        }
        let redirects = UIAction(title: "Always allow jumps to other sites", image: UIImage(systemName: "arrow.triangle.turn.up.right.diamond"), state: rule.allowRedirects ? .on : .off) { _ in
            Store.shared.updateRule(for: site) { $0.allowRedirects.toggle() }
        }
        let info = UIAction(title: stats, image: UIImage(systemName: "chart.bar"), attributes: .disabled) { _ in }
        var children: [UIMenuElement] = [UIMenu(options: .displayInline, children: [info]), toggle, popups, redirects]
        let saved = Store.shared.state.sites.keys.sorted()
        if !saved.isEmpty {
            children.append(UIMenu(title: "Saved site settings", image: UIImage(systemName: "list.bullet"), children: saved.map { key in
                UIAction(title: "Reset \(key)", image: UIImage(systemName: "arrow.uturn.backward")) { _ in
                    Store.shared.state.sites.removeValue(forKey: key)
                }
            }))
        }
        return UIMenu(title: "Protection · \(site)", children: children)
    }

    private func mainMenu(for t: Tab) -> UIMenu {
        let url = t.showingHome ? nil : t.webView.url
        var pageItems: [UIMenuElement] = []
        if let url = url {
            let marked = Store.shared.isBookmarked(url)
            pageItems.append(UIAction(title: marked ? "Remove Bookmark" : "Add Bookmark", image: UIImage(systemName: marked ? "star.fill" : "star")) { [weak self] _ in
                Store.shared.toggleBookmark(title: t.webView.title ?? "", url: url)
                self?.notice.show(marked ? "Bookmark removed" : "Bookmarked", actions: [])
            })
            pageItems.append(UIAction(title: "Share", image: UIImage(systemName: "square.and.arrow.up")) { [weak self] _ in self?.share([url]) })
            pageItems.append(UIAction(title: "Find on Page", image: UIImage(systemName: "doc.text.magnifyingglass")) { _ in
                t.webView.findInteraction?.presentFindNavigator(showingReplace: false)
            })
            pageItems.append(UIAction(title: t.desktopMode ? "Request Mobile Site" : "Request Desktop Site", image: UIImage(systemName: t.desktopMode ? "iphone" : "desktopcomputer")) { _ in
                t.desktopMode.toggle()
                t.lastTap = Date()
                t.webView.reload()
            })
            pageItems.append(UIAction(title: "Add to Home Shortcuts", image: UIImage(systemName: "plus.square")) { [weak self] _ in
                let title = (t.webView.title?.isEmpty == false ? t.webView.title! : Domain.display(url))
                Store.shared.state.shortcuts.append(Shortcut(title: String(title.prefix(18)), url: url.absoluteString))
                self?.notice.show("Added to home", actions: [])
            })
        }
        let tabsItems: [UIMenuElement] = [
            UIAction(title: "New Tab", image: UIImage(systemName: "plus")) { [weak self] _ in self?.newTab(isPrivate: false) },
            UIAction(title: "New Private Tab", image: UIImage(systemName: "eyeglasses")) { [weak self] _ in self?.newTab(isPrivate: true) },
        ]
        let lists: [UIMenuElement] = [
            UIAction(title: "Bookmarks", image: UIImage(systemName: "book")) { [weak self] _ in self?.showBookmarks() },
            UIAction(title: "History", image: UIImage(systemName: "clock")) { [weak self] _ in self?.showHistory() },
            UIAction(title: "Downloads", image: UIImage(systemName: "arrow.down.circle")) { [weak self] _ in self?.openDownloadsFolder() },
        ]
        let settings: [UIMenuElement] = [
            UIAction(title: "Customize Home", image: UIImage(systemName: "paintbrush")) { [weak self] _ in self?.showCustomize() },
            UIAction(title: "Clear Browsing Data…", image: UIImage(systemName: "trash")) { [weak self] _ in self?.confirmClearData() },
            UIAction(title: "About Umbra", image: UIImage(systemName: "info.circle")) { [weak self] _ in self?.present(UIHostingController(rootView: AboutView()), animated: true) },
        ]
        return UIMenu(children: [
            UIMenu(options: .displayInline, children: settings),
            UIMenu(options: .displayInline, children: lists),
            UIMenu(options: .displayInline, children: pageItems),
            UIMenu(options: .displayInline, children: tabsItems),
        ])
    }

    // MARK: sheets

    private var accentColor: Color { Color(uiColor: current?.isPrivate == true ? Palette.privatePurple : Palette.accent) }

    private func presentSheet<V: View>(_ v: V) {
        let host = UIHostingController(rootView: v.preferredColorScheme(.dark))
        if let sheet = host.sheetPresentationController {
            sheet.detents = [.medium(), .large()]
            sheet.prefersGrabberVisible = true
        }
        present(host, animated: true)
    }

    private func showTabs() {
        let infos = tabs.map { t in
            TabInfo(id: t.id, title: t.displayTitle, subtitle: t.showingHome ? "" : Domain.display(t.currentURL),
                    isPrivate: t.isPrivate, isCurrent: t === current)
        }
        presentSheet(TabsView(tabs: infos, accent: accentColor,
            onSelect: { [weak self] id in
                guard let self = self, let t = self.tabs.first(where: { $0.id == id }) else { return }
                self.selectTab(t)
                self.persistTabs()
            },
            onClose: { [weak self] id in
                guard let self = self, let t = self.tabs.first(where: { $0.id == id }) else { return }
                self.closeTab(t)
            },
            onNew: { [weak self] priv in self?.newTab(isPrivate: priv) },
            onCloseAll: { [weak self] privateOnly in self?.closeAll(privateOnly: privateOnly) }))
    }

    private func showBookmarks() {
        let rows = Store.shared.state.bookmarks.map { LinkRow(id: $0.id, title: $0.title, url: $0.url, detail: $0.url) }
        presentSheet(LinkListView(title: "Bookmarks", rows: rows, accent: accentColor,
            emptyText: "No bookmarks yet.\nOpen a page, then ⋯ › Add Bookmark.", clearTitle: nil,
            onOpen: { [weak self] s, priv in self?.openString(s, privateTab: priv) },
            onDelete: { id in Store.shared.state.bookmarks.removeAll { $0.id == id } },
            onClear: nil))
    }

    private func showHistory() {
        let f = DateFormatter()
        f.dateStyle = .short
        f.timeStyle = .short
        let rows = Store.shared.state.history.prefix(1500).map {
            LinkRow(id: $0.id, title: $0.title, url: $0.url, detail: "\(f.string(from: $0.date)) · \(Domain.display(URL(string: $0.url)))")
        }
        presentSheet(LinkListView(title: "History", rows: Array(rows), accent: accentColor,
            emptyText: "Nothing here yet. Private tabs are never kept.", clearTitle: "Clear",
            onOpen: { [weak self] s, priv in self?.openString(s, privateTab: priv) },
            onDelete: { id in Store.shared.state.history.removeAll { $0.id == id } },
            onClear: { Store.shared.state.history.removeAll() }))
    }

    private func showCustomize() {
        presentSheet(CustomizeView())
    }

    private func openString(_ s: String, privateTab: Bool) {
        guard let u = URL(string: s) else { return }
        if privateTab { newTab(isPrivate: true, url: u) } else { open(u) }
    }

    private func editShortcut(_ s: Shortcut?) {
        let alert = UIAlertController(title: s == nil ? "Add shortcut" : "Edit shortcut", message: nil, preferredStyle: .alert)
        alert.addTextField { f in
            f.placeholder = "Name"
            f.text = s?.title
            f.autocapitalizationType = .words
        }
        alert.addTextField { [weak self] f in
            f.placeholder = "Address (e.g. wikipedia.org)"
            f.keyboardType = .URL
            f.autocapitalizationType = .none
            f.autocorrectionType = .no
            if let s = s { f.text = s.url } else if let u = self?.current?.webView.url, self?.current?.showingHome == false { f.text = u.absoluteString }
        }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        alert.addAction(UIAlertAction(title: "Save", style: .default) { _ in
            let rawURL = alert.textFields?[1].text ?? ""
            guard !rawURL.trimmingCharacters(in: .whitespaces).isEmpty else { return }
            let url = CustomizeView.normalize(rawURL)
            var name = (alert.textFields?[0].text ?? "").trimmingCharacters(in: .whitespaces)
            if name.isEmpty { name = Domain.display(URL(string: url)).components(separatedBy: ".").first?.capitalized ?? "Site" }
            if let s = s, let i = Store.shared.state.shortcuts.firstIndex(where: { $0.id == s.id }) {
                Store.shared.state.shortcuts[i].title = name
                Store.shared.state.shortcuts[i].url = url
            } else {
                Store.shared.state.shortcuts.append(Shortcut(title: name, url: url))
            }
        })
        present(alert, animated: true)
    }

    private func confirmClearData() {
        let a = UIAlertController(title: "Clear browsing data?", message: "Removes history, cookies, site sign-ins and cached files. Bookmarks and shortcuts stay.", preferredStyle: .actionSheet)
        a.addAction(UIAlertAction(title: "Clear", style: .destructive) { [weak self] _ in
            Store.shared.state.history.removeAll()
            WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) {
                self?.notice.show("Browsing data cleared", actions: [])
            }
        })
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        a.popoverPresentationController?.sourceView = menuButton
        present(a, animated: true)
    }

    private func share(_ items: [Any]) {
        let vc = UIActivityViewController(activityItems: items, applicationActivities: nil)
        vc.popoverPresentationController?.sourceView = menuButton
        present(vc, animated: true)
    }

    private var downloadsFolder: URL {
        let d = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("Downloads", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }

    private func openDownloadsFolder() {
        let path = downloadsFolder.path
        if let u = URL(string: "shareddocuments://" + (path.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? path)) {
            UIApplication.shared.open(u) { [weak self] ok in
                if !ok { self?.notice.show("Downloads are in Files › On My iPhone › Umbra › Downloads", actions: []) }
            }
        }
    }
}

// MARK: - address field

extension BrowserViewController: UITextFieldDelegate {
    func textFieldDidBeginEditing(_ textField: UITextField) {
        guard let t = current else { return }
        textField.textAlignment = .natural
        textField.text = t.showingHome ? "" : t.currentURL?.absoluteString
        addressTrailing?.constant = -(cancelButton.intrinsicContentSize.width + 22)
        cancelButton.isHidden = false
        reloadButton.isHidden = true
        UIView.animate(withDuration: 0.2) { self.view.layoutIfNeeded() }
        DispatchQueue.main.async { textField.selectAll(nil) }
    }

    func textFieldDidEndEditing(_ textField: UITextField) {
        textField.textAlignment = .center
        addressTrailing?.constant = -12
        cancelButton.isHidden = true
        UIView.animate(withDuration: 0.2) { self.view.layoutIfNeeded() }
        updateUI()
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        let text = textField.text ?? ""
        textField.resignFirstResponder()
        submit(text)
        return false
    }
}

// MARK: - taps from pages

extension BrowserViewController: WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == Protection.tapHandlerName, let wv = message.webView, let t = tab(for: wv) else { return }
        t.lastTap = Date()
        if (message.body as? String) == "overlay" {
            t.overlaysPassed += 1
            if t === current { updateUI() }
        }
    }
}

// MARK: - navigation policy (redirect guard, other-app guard, per-site protection, downloads)

extension BrowserViewController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, preferences: WKWebpagePreferences,
                 decisionHandler: @escaping (WKNavigationActionPolicy, WKWebpagePreferences) -> Void) {
        guard let t = tab(for: webView), let url = action.request.url else {
            decisionHandler(.allow, preferences)
            return
        }
        preferences.preferredContentMode = t.desktopMode ? .desktop : .mobile
        let scheme = (url.scheme ?? "").lowercased()
        let tapped = t.userTappedRecently || action.navigationType == .linkActivated || action.navigationType == .formSubmitted
        let pageSite = Domain.registrable(webView.url?.host)
        let rule = Store.shared.rule(for: pageSite)

        // another app (App Store, phone, mail, maps…): only when you tapped for it
        if !["http", "https", "about", "blob", "data", "file", "javascript"].contains(scheme) {
            decisionHandler(.cancel, preferences)
            if tapped || rule.protectionOff {
                UIApplication.shared.open(url)
            } else {
                t.blockedRedirects += 1
                if t === current {
                    notice.show("Stopped this page opening another app (\(scheme):)", actions: [
                        ("Open anyway", { UIApplication.shared.open(url) }),
                    ])
                    updateUI()
                }
            }
            return
        }

        let isMain = action.targetFrame?.isMainFrame ?? false
        if isMain {
            // a script jump to another site that you didn't tap for
            let targetSite = Domain.registrable(url.host)
            if action.navigationType == .other, !tapped, !webView.isLoading, webView.url != nil,
               !pageSite.isEmpty, !targetSite.isEmpty, targetSite != pageSite,
               !rule.protectionOff, !rule.allowRedirects {
                decisionHandler(.cancel, preferences)
                t.blockedRedirects += 1
                if t === current {
                    notice.show("Stopped a jump to \(Domain.display(url))", actions: [
                        ("Go anyway", { [weak t] in t?.lastTap = Date(); t?.webView.load(URLRequest(url: url)) }),
                        ("Always allow here", { [weak t] in
                            Store.shared.updateRule(for: pageSite) { $0.allowRedirects = true }
                            t?.lastTap = Date(); t?.webView.load(URLRequest(url: url))
                        }),
                    ])
                    updateUI()
                }
                return
            }
            if targetSite != pageSite || webView.url == nil {
                t.blockedPopups = 0
                t.blockedRedirects = 0
                t.overlaysPassed = 0
            }
            Protection.apply(!Store.shared.rule(for: targetSite).protectionOff, to: webView.configuration.userContentController)
        }
        if action.shouldPerformDownload {
            decisionHandler(.download, preferences)
            return
        }
        decisionHandler(.allow, preferences)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if navigationResponse.isForMainFrame,
           let http = navigationResponse.response as? HTTPURLResponse,
           let cd = http.value(forHTTPHeaderField: "Content-Disposition"),
           cd.lowercased().hasPrefix("attachment") {
            decisionHandler(.download)
            return
        }
        decisionHandler(navigationResponse.canShowMIMEType ? .allow : .download)
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard let t = tab(for: webView) else { return }
        if !t.isPrivate, let url = webView.url, ["http", "https"].contains(url.scheme ?? "") {
            Store.shared.addHistory(title: webView.title ?? "", url: url)
        }
        if t === current { updateUI() }
        persistTabs()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        showLoadError(error, in: webView)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        showLoadError(error, in: webView)
    }

    private func showLoadError(_ error: Error, in webView: WKWebView) {
        let e = error as NSError
        if e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled { return }
        if e.domain == "WebKitErrorDomain" && (e.code == 102 || e.code == 204) { return }   // became a download / handed to a plug-in
        guard let t = tab(for: webView), t === current else { return }
        notice.show("Couldn't open the page: \(e.localizedDescription)", actions: [
            ("Retry", { [weak t] in t?.lastTap = Date(); t?.webView.reload() }),
        ])
        updateUI()
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }
}

// MARK: - pop-ups, page dialogs, long-press menus

extension BrowserViewController: WKUIDelegate {
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let opener = tab(for: webView) else { return nil }
        let site = Domain.registrable(webView.url?.host)
        let rule = Store.shared.rule(for: site)
        let url = action.request.url
        if opener.userTappedRecently || action.navigationType == .linkActivated || rule.allowPopups || rule.protectionOff {
            let t = newTab(isPrivate: opener.isPrivate, configuration: configuration, after: opener, select: true)
            t.lastTap = Date()
            return t.webView
        }
        opener.blockedPopups += 1
        if opener === current {
            let label = url.map { Domain.display($0) } ?? ""
            var actions: [(String, () -> Void)] = []
            if let url = url, url.scheme?.hasPrefix("http") == true {
                actions.append(("Allow once", { [weak self, weak opener] in
                    self?.newTab(isPrivate: opener?.isPrivate ?? false, url: url, after: opener)
                }))
            }
            actions.append(("Always allow here", { Store.shared.updateRule(for: site) { $0.allowPopups = true } }))
            notice.show(label.isEmpty ? "Blocked a pop-up" : "Blocked a pop-up to \(label)", actions: actions)
            updateUI()
        }
        return nil
    }

    func webViewDidClose(_ webView: WKWebView) {
        if let t = tab(for: webView) { closeTab(t) }
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        guard presentedViewController == nil else { completionHandler(); return }
        let a = UIAlertController(title: frame.securityOrigin.host, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard presentedViewController == nil else { completionHandler(false); return }
        let a = UIAlertController(title: frame.securityOrigin.host, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        guard presentedViewController == nil else { completionHandler(nil); return }
        let a = UIAlertController(title: frame.securityOrigin.host, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(a.textFields?.first?.text) })
        present(a, animated: true)
    }

    func webView(_ webView: WKWebView, contextMenuConfigurationForElement elementInfo: WKContextMenuElementInfo,
                 completionHandler: @escaping (UIContextMenuConfiguration?) -> Void) {
        guard let url = elementInfo.linkURL else { completionHandler(nil); return }
        let isPrivate = tab(for: webView)?.isPrivate ?? false
        let opener = tab(for: webView)
        let cfg = UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak self] _ in
            UIMenu(title: url.absoluteString, children: [
                UIAction(title: "Open in New Tab", image: UIImage(systemName: "plus.square.on.square")) { _ in
                    self?.newTab(isPrivate: isPrivate, url: url, after: opener, select: false)
                    self?.notice.show("Opened in a new tab", actions: [("Show", {
                        if let t = self?.tabs.last(where: { $0.pendingURL == url || $0.webView.url == url }) { self?.selectTab(t) }
                    })])
                },
                UIAction(title: "Open in Private Tab", image: UIImage(systemName: "eyeglasses")) { _ in
                    self?.newTab(isPrivate: true, url: url, after: opener)
                },
                UIAction(title: "Copy Link", image: UIImage(systemName: "doc.on.doc")) { _ in UIPasteboard.general.url = url },
                UIAction(title: "Share Link", image: UIImage(systemName: "square.and.arrow.up")) { _ in self?.share([url]) },
                UIAction(title: "Add to Home Shortcuts", image: UIImage(systemName: "plus.square")) { _ in
                    let name = Domain.display(url).components(separatedBy: ".").first?.capitalized ?? "Site"
                    Store.shared.state.shortcuts.append(Shortcut(title: name, url: url.absoluteString))
                },
            ])
        }
        completionHandler(cfg)
    }

    func webView(_ webView: WKWebView, contextMenuForElement elementInfo: WKContextMenuElementInfo,
                 willCommitWithAnimator animator: UIContextMenuInteractionCommitAnimating) {
        guard let url = elementInfo.linkURL, let t = tab(for: webView) else { return }
        animator.addCompletion { [weak self] in self?.open(url, in: t) }
    }

    // camera / microphone for sites (video calls): ask each time, as Safari does
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.prompt)
    }
}

// MARK: - downloads

extension BrowserViewController: WKDownloadDelegate {
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        let dir = downloadsFolder
        let name = suggestedFilename.isEmpty ? "download" : suggestedFilename
        let base = (name as NSString).deletingPathExtension
        let ext = (name as NSString).pathExtension
        var dest = dir.appendingPathComponent(name)
        var i = 1
        while FileManager.default.fileExists(atPath: dest.path) {
            dest = dir.appendingPathComponent(ext.isEmpty ? "\(base) (\(i))" : "\(base) (\(i)).\(ext)")
            i += 1
        }
        downloadDestinations[ObjectIdentifier(download)] = dest
        notice.show("Downloading \(dest.lastPathComponent)…", actions: [])
        completionHandler(dest)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let dest = downloadDestinations.removeValue(forKey: ObjectIdentifier(download)) else { return }
        notice.show("Downloaded \(dest.lastPathComponent)", actions: [
            ("Open", { [weak self] in self?.share([dest]) }),
            ("Show in Files", { [weak self] in self?.openDownloadsFolder() }),
        ])
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        let dest = downloadDestinations.removeValue(forKey: ObjectIdentifier(download))
        notice.show("Download failed\(dest.map { ": " + $0.lastPathComponent } ?? "")", actions: [])
    }
}

// MARK: - the notice bar (blocked pop-ups, stopped jumps, downloads)

final class NoticeBar: UIView {
    private let label = UILabel()
    private let buttons = UIStackView()
    private var hideWork: DispatchWorkItem?

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = Palette.panel2
        layer.cornerRadius = 14
        layer.borderWidth = 1
        layer.borderColor = Palette.line.cgColor
        layer.shadowColor = UIColor.black.cgColor
        layer.shadowOpacity = 0.5
        layer.shadowRadius = 12
        isHidden = true
        alpha = 0

        label.font = .systemFont(ofSize: 14, weight: .medium)
        label.textColor = Palette.bone
        label.numberOfLines = 2
        buttons.axis = .horizontal
        buttons.spacing = 6
        let close = UIButton(type: .system)
        close.setImage(UIImage(systemName: "xmark", withConfiguration: UIImage.SymbolConfiguration(pointSize: 12, weight: .bold)), for: .normal)
        close.tintColor = Palette.sub
        close.addAction(UIAction { [weak self] _ in self?.hide() }, for: .touchUpInside)
        close.setContentHuggingPriority(.required, for: .horizontal)

        let top = UIStackView(arrangedSubviews: [label, close])
        top.axis = .horizontal
        top.spacing = 8
        top.alignment = .center
        let stack = UIStackView(arrangedSubviews: [top, buttons])
        stack.axis = .vertical
        stack.spacing = 8
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: topAnchor, constant: 12),
            stack.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -12),
            stack.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 14),
            stack.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -10),
        ])
    }
    required init?(coder: NSCoder) { fatalError() }

    func show(_ text: String, actions: [(String, () -> Void)]) {
        label.text = text
        buttons.arrangedSubviews.forEach { $0.removeFromSuperview() }
        let accent = Palette.accent
        for (title, run) in actions {
            var cfg = UIButton.Configuration.filled()
            cfg.title = title
            cfg.baseBackgroundColor = accent
            cfg.baseForegroundColor = accent.isDark ? .white : .black
            cfg.cornerStyle = .capsule
            cfg.buttonSize = .small
            let b = UIButton(configuration: cfg, primaryAction: UIAction { [weak self] _ in
                run()
                self?.hide()
            })
            buttons.addArrangedSubview(b)
        }
        let spacer = UIView()
        spacer.setContentHuggingPriority(.defaultLow, for: .horizontal)
        buttons.addArrangedSubview(spacer)
        buttons.isHidden = actions.isEmpty
        superview?.bringSubviewToFront(self)
        isHidden = false
        UIView.animate(withDuration: 0.18) { self.alpha = 1 }
        hideWork?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.hide() }
        hideWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + (actions.isEmpty ? 3.5 : 10), execute: work)
    }

    func hide() {
        hideWork?.cancel()
        guard !isHidden else { return }
        UIView.animate(withDuration: 0.18, animations: { self.alpha = 0 }) { _ in
            if self.alpha == 0 { self.isHidden = true }
        }
    }
}
