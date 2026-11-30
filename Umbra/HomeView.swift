import UIKit

// The home page: near-black space, the UMBRA wordmark, a wide search field, YouTube → Reddit → (+),
// and the round pencil button bottom-right that opens Customize.
final class HomeView: UIView, UITextFieldDelegate {
    var onSubmit: ((String) -> Void)?
    var onOpen: ((URL) -> Void)?
    var onAddShortcut: (() -> Void)?
    var onEditShortcut: ((Shortcut) -> Void)?
    var onCustomize: (() -> Void)?
    var onOpenInNewTab: ((URL, Bool) -> Void)?

    private let wordmark = UILabel()
    private let tagline = UILabel()
    let searchField = UITextField()
    private let searchBox = UIView()
    private let grid = UIStackView()
    private let pencil = UIButton(type: .system)
    private let column = UIStackView()
    var isPrivate = false { didSet { reload() } }

    override init(frame: CGRect) {
        super.init(frame: frame)
        build()
        reload()
        NotificationCenter.default.addObserver(self, selector: #selector(storeChanged), name: .umbraStoreChanged, object: nil)
    }
    required init?(coder: NSCoder) { fatalError() }

    @objc private func storeChanged() { reload() }

    private func build() {
        wordmark.textAlignment = .center
        tagline.textAlignment = .center
        tagline.font = .mono(10)

        searchBox.layer.cornerRadius = 24
        searchBox.layer.borderWidth = 1
        searchBox.translatesAutoresizingMaskIntoConstraints = false
        let glass = UIImageView(image: UIImage(systemName: "magnifyingglass"))
        glass.translatesAutoresizingMaskIntoConstraints = false
        glass.contentMode = .scaleAspectFit
        glass.tag = 7
        searchField.translatesAutoresizingMaskIntoConstraints = false
        searchField.font = .systemFont(ofSize: 17)
        searchField.keyboardType = .webSearch
        searchField.returnKeyType = .go
        searchField.autocapitalizationType = .none
        searchField.autocorrectionType = .no
        searchField.clearButtonMode = .whileEditing
        searchField.delegate = self
        searchBox.addSubview(glass)
        searchBox.addSubview(searchField)
        NSLayoutConstraint.activate([
            searchBox.heightAnchor.constraint(equalToConstant: 48),
            glass.leadingAnchor.constraint(equalTo: searchBox.leadingAnchor, constant: 16),
            glass.centerYAnchor.constraint(equalTo: searchBox.centerYAnchor),
            glass.widthAnchor.constraint(equalToConstant: 18),
            searchField.leadingAnchor.constraint(equalTo: glass.trailingAnchor, constant: 10),
            searchField.trailingAnchor.constraint(equalTo: searchBox.trailingAnchor, constant: -12),
            searchField.topAnchor.constraint(equalTo: searchBox.topAnchor),
            searchField.bottomAnchor.constraint(equalTo: searchBox.bottomAnchor),
        ])

        grid.axis = .vertical
        grid.spacing = 18
        grid.alignment = .center

        column.axis = .vertical
        column.alignment = .fill
        column.spacing = 0
        column.translatesAutoresizingMaskIntoConstraints = false
        column.addArrangedSubview(wordmark)
        column.setCustomSpacing(4, after: wordmark)
        column.addArrangedSubview(tagline)
        column.setCustomSpacing(30, after: tagline)
        column.addArrangedSubview(searchBox)
        column.setCustomSpacing(36, after: searchBox)
        column.addArrangedSubview(grid)
        addSubview(column)

        pencil.translatesAutoresizingMaskIntoConstraints = false
        pencil.setImage(UIImage(systemName: "pencil", withConfiguration: UIImage.SymbolConfiguration(pointSize: 18, weight: .semibold)), for: .normal)
        pencil.layer.cornerRadius = 26
        pencil.accessibilityLabel = "Customize home"
        pencil.addAction(UIAction { [weak self] _ in self?.onCustomize?() }, for: .touchUpInside)
        addSubview(pencil)

        let width = column.widthAnchor.constraint(equalToConstant: 560)
        width.priority = .defaultHigh
        NSLayoutConstraint.activate([
            column.centerXAnchor.constraint(equalTo: centerXAnchor),
            column.centerYAnchor.constraint(equalTo: centerYAnchor, constant: -40),
            width,
            column.leadingAnchor.constraint(greaterThanOrEqualTo: safeAreaLayoutGuide.leadingAnchor, constant: 20),
            column.trailingAnchor.constraint(lessThanOrEqualTo: safeAreaLayoutGuide.trailingAnchor, constant: -20),
            column.topAnchor.constraint(greaterThanOrEqualTo: safeAreaLayoutGuide.topAnchor, constant: 12),
            pencil.widthAnchor.constraint(equalToConstant: 52),
            pencil.heightAnchor.constraint(equalToConstant: 52),
            pencil.trailingAnchor.constraint(equalTo: safeAreaLayoutGuide.trailingAnchor, constant: -20),
            pencil.bottomAnchor.constraint(equalTo: safeAreaLayoutGuide.bottomAnchor, constant: -20),
        ])

        let tap = UITapGestureRecognizer(target: self, action: #selector(backgroundTapped))
        tap.cancelsTouchesInView = false
        addGestureRecognizer(tap)
    }

    @objc private func backgroundTapped() { searchField.resignFirstResponder() }

    func reload() {
        let bg = Palette.background
        backgroundColor = bg
        let textColor = bg.isDark ? Palette.bone : UIColor(white: 0.08, alpha: 1)
        let subColor = bg.isDark ? Palette.sub : UIColor(white: 0.35, alpha: 1)
        let accent = isPrivate ? Palette.privatePurple : Palette.accent

        wordmark.attributedText = NSAttributedString(string: isPrivate ? "UMBRA·PRIVATE" : "UMBRA", attributes: [
            .font: UIFont.condensed(isPrivate ? 40 : 54, .black),
            .foregroundColor: textColor,
            .kern: 6,
        ])
        tagline.attributedText = NSAttributedString(string: isPrivate
            ? "NOTHING FROM THIS TAB IS KEPT WHEN IT CLOSES"
            : "YOUR BROWSER · NO ACCOUNT · NOTHING SENT HOME", attributes: [
            .font: UIFont.mono(9.5),
            .foregroundColor: isPrivate ? Palette.privatePurple : accent,
            .kern: 1.6,
        ])

        searchBox.backgroundColor = bg.isDark ? Palette.panel2 : UIColor(white: 0.94, alpha: 1)
        searchBox.layer.borderColor = (bg.isDark ? Palette.line : UIColor(white: 0.82, alpha: 1)).cgColor
        (searchBox.viewWithTag(7) as? UIImageView)?.tintColor = subColor
        searchField.textColor = textColor
        searchField.tintColor = accent
        searchField.attributedPlaceholder = NSAttributedString(
            string: "Search with \(Store.shared.state.search.name) or enter address",
            attributes: [.foregroundColor: subColor])

        pencil.backgroundColor = accent
        pencil.tintColor = accent.isDark ? .white : .black
        pencil.layer.shadowColor = accent.cgColor
        pencil.layer.shadowOpacity = 0.35
        pencil.layer.shadowRadius = 10
        pencil.layer.shadowOffset = .zero

        buildTiles(textColor: subColor, accent: accent, dark: bg.isDark)
    }

    private func buildTiles(textColor: UIColor, accent: UIColor, dark: Bool) {
        grid.arrangedSubviews.forEach { $0.removeFromSuperview() }
        let state = Store.shared.state
        grid.isHidden = !state.theme.showShortcuts
        guard state.theme.showShortcuts else { return }

        var tiles: [UIView] = state.shortcuts.map { tile(for: $0, textColor: textColor, dark: dark) }
        tiles.append(addTile(accent: accent, textColor: textColor))
        let perRow = 4
        var i = 0
        while i < tiles.count {
            let row = UIStackView(arrangedSubviews: Array(tiles[i..<min(i + perRow, tiles.count)]))
            row.axis = .horizontal
            row.spacing = 18
            row.alignment = .top
            grid.addArrangedSubview(row)
            i += perRow
        }
    }

    private func tileFrame(_ content: UIView, title: String, textColor: UIColor) -> (UIStackView, UIView) {
        let box = UIView()
        box.translatesAutoresizingMaskIntoConstraints = false
        box.widthAnchor.constraint(equalToConstant: 64).isActive = true
        box.heightAnchor.constraint(equalToConstant: 64).isActive = true
        content.translatesAutoresizingMaskIntoConstraints = false
        box.addSubview(content)
        let label = UILabel()
        label.text = title
        label.font = .systemFont(ofSize: 12, weight: .medium)
        label.textColor = textColor
        label.textAlignment = .center
        label.lineBreakMode = .byTruncatingTail
        label.widthAnchor.constraint(equalToConstant: 72).isActive = true
        let v = UIStackView(arrangedSubviews: [box, label])
        v.axis = .vertical
        v.alignment = .center
        v.spacing = 7
        return (v, box)
    }

    private func tile(for s: Shortcut, textColor: UIColor, dark: Bool) -> UIView {
        let button = UIButton(type: .custom)
        button.backgroundColor = dark ? Palette.panel2 : UIColor(white: 0.93, alpha: 1)
        button.layer.cornerRadius = 14
        button.layer.borderWidth = 1
        button.layer.borderColor = (dark ? Palette.line : UIColor(white: 0.85, alpha: 1)).cgColor
        button.clipsToBounds = true
        button.accessibilityLabel = s.title

        let icon = UIImageView()
        icon.contentMode = .scaleAspectFit
        icon.translatesAutoresizingMaskIntoConstraints = false
        icon.layer.cornerRadius = 6
        icon.clipsToBounds = true
        icon.isUserInteractionEnabled = false
        button.addSubview(icon)
        NSLayoutConstraint.activate([
            icon.centerXAnchor.constraint(equalTo: button.centerXAnchor),
            icon.centerYAnchor.constraint(equalTo: button.centerYAnchor),
            icon.widthAnchor.constraint(equalToConstant: 34),
            icon.heightAnchor.constraint(equalToConstant: 34),
        ])
        icon.image = Favicons.placeholder(for: s)
        let url = URL(string: s.url)
        if let host = url?.host {
            Favicons.shared.load(host: host) { [weak icon] img in
                if let img = img { icon?.image = img }
            }
        }

        if let url = url {
            button.addAction(UIAction { [weak self] _ in self?.onOpen?(url) }, for: .touchUpInside)
        }
        var items: [UIMenuElement] = []
        if let url = url {
            items.append(UIAction(title: "Open in New Tab", image: UIImage(systemName: "plus.square.on.square")) { [weak self] _ in self?.onOpenInNewTab?(url, false) })
            items.append(UIAction(title: "Open in Private Tab", image: UIImage(systemName: "eyeglasses")) { [weak self] _ in self?.onOpenInNewTab?(url, true) })
        }
        items.append(UIAction(title: "Edit", image: UIImage(systemName: "pencil")) { [weak self] _ in self?.onEditShortcut?(s) })
        items.append(UIAction(title: "Move Left", image: UIImage(systemName: "arrow.left")) { _ in HomeView.move(s, by: -1) })
        items.append(UIAction(title: "Move Right", image: UIImage(systemName: "arrow.right")) { _ in HomeView.move(s, by: 1) })
        items.append(UIAction(title: "Remove", image: UIImage(systemName: "trash"), attributes: .destructive) { _ in
            Store.shared.state.shortcuts.removeAll { $0.id == s.id }
        })
        button.menu = UIMenu(title: s.title, children: items)
        button.showsMenuAsPrimaryAction = false

        let (v, box) = tileFrame(button, title: s.title, textColor: textColor)
        NSLayoutConstraint.activate([
            button.topAnchor.constraint(equalTo: box.topAnchor),
            button.bottomAnchor.constraint(equalTo: box.bottomAnchor),
            button.leadingAnchor.constraint(equalTo: box.leadingAnchor),
            button.trailingAnchor.constraint(equalTo: box.trailingAnchor),
        ])
        return v
    }

    private static func move(_ s: Shortcut, by delta: Int) {
        var list = Store.shared.state.shortcuts
        guard let i = list.firstIndex(where: { $0.id == s.id }) else { return }
        let j = i + delta
        guard j >= 0, j < list.count else { return }
        list.swapAt(i, j)
        Store.shared.state.shortcuts = list
    }

    private func addTile(accent: UIColor, textColor: UIColor) -> UIView {
        let button = UIButton(type: .system)
        button.backgroundColor = accent
        button.tintColor = accent.isDark ? .white : .black
        button.setImage(UIImage(systemName: "plus", withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .bold)), for: .normal)
        button.layer.cornerRadius = 22
        button.accessibilityLabel = "Add shortcut"
        button.addAction(UIAction { [weak self] _ in self?.onAddShortcut?() }, for: .touchUpInside)
        let (v, box) = tileFrame(button, title: "Add", textColor: textColor)
        NSLayoutConstraint.activate([
            button.centerXAnchor.constraint(equalTo: box.centerXAnchor),
            button.centerYAnchor.constraint(equalTo: box.centerYAnchor),
            button.widthAnchor.constraint(equalToConstant: 44),
            button.heightAnchor.constraint(equalToConstant: 44),
        ])
        return v
    }

    // MARK: search field

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        let text = textField.text ?? ""
        textField.text = ""
        textField.resignFirstResponder()
        onSubmit?(text)
        return false
    }
}

// Site icons for the shortcut tiles: the site's own apple-touch-icon or favicon, cached on the phone.
final class Favicons {
    static let shared = Favicons()
    private var memory: [String: UIImage] = [:]
    private let dir: URL = {
        let d = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("Favicons", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()

    func load(host: String, _ done: @escaping (UIImage?) -> Void) {
        if let img = memory[host] { done(img); return }
        let file = dir.appendingPathComponent(host + ".png")
        if let data = try? Data(contentsOf: file), let img = UIImage(data: data) {
            memory[host] = img
            done(img)
            return
        }
        let candidates = ["https://\(host)/apple-touch-icon.png", "https://\(host)/favicon.ico"].compactMap(URL.init(string:))
        fetch(candidates, file: file, host: host, done)
    }

    private func fetch(_ urls: [URL], file: URL, host: String, _ done: @escaping (UIImage?) -> Void) {
        guard let url = urls.first else { DispatchQueue.main.async { done(nil) }; return }
        var req = URLRequest(url: url, cachePolicy: .returnCacheDataElseLoad, timeoutInterval: 10)
        req.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", forHTTPHeaderField: "User-Agent")
        URLSession.shared.dataTask(with: req) { [weak self] data, response, _ in
            guard let self = self else { return }
            let ok = (response as? HTTPURLResponse).map { (200..<300).contains($0.statusCode) } ?? false
            if ok, let data = data, let img = UIImage(data: data), img.size.width >= 16 {
                try? img.pngData()?.write(to: file)
                DispatchQueue.main.async {
                    self.memory[host] = img
                    done(img)
                }
            } else {
                self.fetch(Array(urls.dropFirst()), file: file, host: host, done)
            }
        }.resume()
    }

    /// A letter tile until (or instead of) the real icon.
    static func placeholder(for s: Shortcut) -> UIImage {
        let letter = String(s.title.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased()
        let color: UIColor
        let host = URL(string: s.url)?.host ?? ""
        if host.contains("youtube") { color = UIColor(hex: "#ff0033")! }
        else if host.contains("reddit") { color = UIColor(hex: "#ff4500")! }
        else { color = Palette.line }
        let size = CGSize(width: 68, height: 68)
        return UIGraphicsImageRenderer(size: size).image { ctx in
            color.setFill()
            UIBezierPath(roundedRect: CGRect(origin: .zero, size: size), cornerRadius: 14).fill()
            let attrs: [NSAttributedString.Key: Any] = [.font: UIFont.condensed(36, .heavy), .foregroundColor: UIColor.white]
            let str = NSAttributedString(string: letter.isEmpty ? "•" : letter, attributes: attrs)
            let b = str.size()
            str.draw(at: CGPoint(x: (size.width - b.width) / 2, y: (size.height - b.height) / 2))
        }
    }
}
