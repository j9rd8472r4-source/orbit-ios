import UIKit

/// Plain-text diagnostics: everything the person needs to paste back, one Copy button.
final class DiagnosticsViewController: UIViewController {
    var onSettingsChanged: (() -> Void)?
    private let text = UITextView()
    private let noAdSwitch = UISwitch()
    private let coldSwitch = UISwitch()
    private let diag = Diagnostics.shared
    private var previousOnChange: (() -> Void)?

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Signal 7 diagnostics"
        view.backgroundColor = .systemBackground
        navigationItem.leftBarButtonItem = UIBarButtonItem(barButtonSystemItem: .done, target: self, action: #selector(close))
        navigationItem.rightBarButtonItems = [
            UIBarButtonItem(title: "Copy all", style: .done, target: self, action: #selector(copyAll)),
            UIBarButtonItem(title: "Clear", style: .plain, target: self, action: #selector(clearAll)),
        ]

        noAdSwitch.isOn = Settings.noAd
        coldSwitch.isOn = Settings.cold
        noAdSwitch.addTarget(self, action: #selector(switched), for: .valueChanged)
        coldSwitch.addTarget(self, action: #selector(switched), for: .valueChanged)

        func row(_ label: String, _ detail: String, _ sw: UISwitch) -> UIView {
            let l = UILabel()
            l.numberOfLines = 0
            let a = NSMutableAttributedString(string: label, attributes: [.font: UIFont.systemFont(ofSize: 15, weight: .semibold)])
            a.append(NSAttributedString(string: "\n" + detail, attributes: [.font: UIFont.systemFont(ofSize: 12), .foregroundColor: UIColor.secondaryLabel]))
            l.attributedText = a
            let s = UIStackView(arrangedSubviews: [l, sw])
            s.alignment = .center
            s.spacing = 12
            return s
        }
        let rows = UIStackView(arrangedSubviews: [
            row("No-ad player request", "Asks YouTube for an ad-free player so the video isn't held back. Ads are removed either way.", noAdSwitch),
            row("Fresh request on watch pages", "If a whole watch page arrives with ads planned, ask again with the flag.", coldSwitch),
        ])
        rows.axis = .vertical
        rows.spacing = 10

        text.isEditable = false
        text.font = .monospacedSystemFont(ofSize: 11, weight: .regular)
        text.backgroundColor = .secondarySystemBackground
        text.layer.cornerRadius = 8

        rows.translatesAutoresizingMaskIntoConstraints = false
        text.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(rows)
        view.addSubview(text)
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            rows.topAnchor.constraint(equalTo: g.topAnchor, constant: 12),
            rows.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 16),
            rows.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -16),
            text.topAnchor.constraint(equalTo: rows.bottomAnchor, constant: 12),
            text.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 8),
            text.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -8),
            text.bottomAnchor.constraint(equalTo: g.bottomAnchor, constant: -8),
        ])

        previousOnChange = diag.onChange
        diag.onChange = { [weak self] in
            self?.previousOnChange?()
            self?.reload()
        }
        reload()
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        if isBeingDismissed || navigationController?.isBeingDismissed == true { diag.onChange = previousOnChange }
    }

    private func reload() { text.text = diag.report() }

    @objc private func switched() {
        Settings.noAd = noAdSwitch.isOn
        Settings.cold = coldSwitch.isOn
        onSettingsChanged?()
        reload()
    }

    @objc private func copyAll() {
        UIPasteboard.general.string = diag.report()
        navigationItem.rightBarButtonItems?.first?.title = "Copied ✓"
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
            self?.navigationItem.rightBarButtonItems?.first?.title = "Copy all"
        }
    }

    @objc private func clearAll() {
        let alert = UIAlertController(title: "Clear all trials?", message: nil, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        alert.addAction(UIAlertAction(title: "Clear", style: .destructive) { [weak self] _ in
            self?.diag.clear()
            self?.reload()
        })
        present(alert, animated: true)
    }

    @objc private func close() {
        diag.onChange = previousOnChange
        dismiss(animated: true)
    }
}
