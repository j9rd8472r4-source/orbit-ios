import AVFoundation

#if SIGNAL
// Signal 3.22: videos kept on the phone for playlists you download (Web/playlists.js). One video at a time: the page looks
// up its stream address (one normal lookup, counted like a play's) and hands it over with `videoDownload`; iOS's own HLS
// downloader (AVAssetDownloadURLSession, a background session, so it carries on with Signal closed) saves the ~720p
// picture and its default sound as a .movpkg in the app's Library. VideoPlayer.play plays that copy instead of the
// network whenever one exists for the video id. The page says which ids it still wants (`videoDownloadsKeep`); the rest
// are deleted. The page hears back through window.signalOffline({ ids, active, progress, bytes, failed, error }).
final class VideoDownloads: NSObject, AVAssetDownloadDelegate {
    static let shared = VideoDownloads()

    var onChange: (([String: Any]) -> Void)?
    var backgroundDone: (() -> Void)?   // iOS's completion handler when it woke Signal for finished downloads

    private let defaultsKey = "signalOfflineVideos"
    private var files: [String: String] = [:]   // video id -> path of its .movpkg, relative to the home folder
    private var tasks: [String: AVAssetDownloadTask] = [:]
    private var progress: [String: Double] = [:]
    private var lastSent = Date.distantPast
    private lazy var anyNetwork = makeSession("app.signal.videos.offline", cellular: true)
    private lazy var wifiOnly = makeSession("app.signal.videos.offline.wifi", cellular: false)

    private override init() {
        super.init()
        files = UserDefaults.standard.dictionary(forKey: defaultsKey) as? [String: String] ?? [:]
        files = files.filter { FileManager.default.fileExists(atPath: Self.absolute($0.value).path) }
        // reattach to downloads still running from an earlier launch
        for session in [anyNetwork, wifiOnly] {
            session.getAllTasks { [weak self] list in
                DispatchQueue.main.async {
                    for case let t as AVAssetDownloadTask in list {
                        guard let id = t.taskDescription, t.state == .running || t.state == .suspended else { continue }
                        self?.tasks[id] = t
                    }
                    self?.changed(force: true)
                }
            }
        }
    }

    private func makeSession(_ id: String, cellular: Bool) -> AVAssetDownloadURLSession {
        let config = URLSessionConfiguration.background(withIdentifier: id)
        config.allowsCellularAccess = cellular
        config.sessionSendsLaunchEvents = true
        return AVAssetDownloadURLSession(configuration: config, assetDownloadDelegate: self, delegateQueue: .main)
    }

    private static let safeId = try! NSRegularExpression(pattern: "^[A-Za-z0-9_-]{11}$")
    static func valid(_ id: String) -> Bool { safeId.firstMatch(in: id, range: NSRange(id.startIndex..., in: id)) != nil }
    private static func absolute(_ relative: String) -> URL { URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent(relative) }

    var ids: [String] { Array(files.keys) }

    private var cachedBytes: Int64?
    var bytes: Int64 {
        if let cachedBytes { return cachedBytes }
        let n = measured
        cachedBytes = n
        return n
    }
    private var measured: Int64 {
        files.values.reduce(0) { total, rel in
            let root = Self.absolute(rel)
            guard let walk = FileManager.default.enumerator(at: root, includingPropertiesForKeys: [.totalFileAllocatedSizeKey]) else { return total }
            var n: Int64 = 0
            for case let f as URL in walk { n += Int64((try? f.resourceValues(forKeys: [.totalFileAllocatedSizeKey]).totalFileAllocatedSize) ?? 0) }
            return total + n
        }
    }

    // The copy on the phone, ready to play without a network.
    func asset(for id: String) -> AVURLAsset? {
        guard let rel = files[id] else { return nil }
        let url = Self.absolute(rel)
        guard FileManager.default.fileExists(atPath: url.path) else { files[id] = nil; persist(); changed(force: true); return nil }
        return AVURLAsset(url: url)
    }

    func start(id: String, url: URL, title: String, cellular: Bool) {
        guard Self.valid(id), files[id] == nil, tasks[id] == nil, url.scheme == "https" else { changed(force: true); return }
        let asset = AVURLAsset(url: url)
        // about 720p: YouTube's 720p H.264 entries sit around 1.5-2.5 Mbit/s; iOS takes the lowest entry at or above this
        let options: [String: Any] = [AVAssetDownloadTaskMinimumRequiredMediaBitrateKey: 1_500_000]
        guard let task = (cellular ? anyNetwork : wifiOnly).makeAssetDownloadTask(asset: asset, assetTitle: String(title.prefix(120)), assetArtworkData: nil, options: options) else {
            changed(force: true, failed: id, error: "iOS couldn't start the download.")
            return
        }
        task.taskDescription = id
        tasks[id] = task
        progress[id] = 0
        task.resume()
        changed(force: true)
    }

    // Everything not in `keep` goes: running downloads are cancelled, kept copies deleted.
    func keep(_ keep: Set<String>) {
        for (id, t) in tasks where !keep.contains(id) { t.cancel(); tasks[id] = nil; progress[id] = nil }
        for (id, rel) in files where !keep.contains(id) {
            try? FileManager.default.removeItem(at: Self.absolute(rel))
            files[id] = nil
        }
        persist()
        changed(force: true)
    }

    private func persist() { cachedBytes = nil; UserDefaults.standard.set(files, forKey: defaultsKey) }

    func state() -> [String: Any] {
        let active = tasks.keys.first
        return ["ids": ids, "active": active ?? NSNull(), "progress": active.flatMap { progress[$0] } ?? 0, "bytes": bytes]
    }

    private func changed(force: Bool = false, failed: String? = nil, error: String? = nil) {
        guard force || Date().timeIntervalSince(lastSent) > 0.5 else { return }
        lastSent = Date()
        var s = state()
        if let failed { s["failed"] = failed; s["error"] = error ?? "The download failed." }
        onChange?(s)
    }

    // ---- AVAssetDownloadDelegate
    private var locations: [String: URL] = [:]

    func urlSession(_ session: URLSession, assetDownloadTask: AVAssetDownloadTask, didFinishDownloadingTo location: URL) {
        guard let id = assetDownloadTask.taskDescription else { return }
        locations[id] = location
    }

    func urlSession(_ session: URLSession, assetDownloadTask: AVAssetDownloadTask, didLoad timeRange: CMTimeRange, totalTimeRangesLoaded loadedTimeRanges: [NSValue], timeRangeExpectedToLoad: CMTimeRange) {
        guard let id = assetDownloadTask.taskDescription else { return }
        let total = timeRangeExpectedToLoad.duration.seconds
        let done = loadedTimeRanges.map { $0.timeRangeValue.duration.seconds }.filter { $0.isFinite }.reduce(0, +)
        if total.isFinite, total > 0 { progress[id] = min(1, done / total) }
        changed()
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let id = task.taskDescription else { return }
        let location = locations.removeValue(forKey: id)
        let wanted = tasks[id] != nil   // (a cancelled one was already let go by keep())
        tasks[id] = nil; progress[id] = nil
        if let error {
            if let location { try? FileManager.default.removeItem(at: location) }
            if (error as NSError).code == NSURLErrorCancelled, !wanted { changed(force: true); return }
            changed(force: true, failed: id, error: error.localizedDescription)
            return
        }
        guard wanted, let location else { if let location { try? FileManager.default.removeItem(at: location) }; changed(force: true); return }
        let home = NSHomeDirectory()
        let path = location.path
        files[id] = path.hasPrefix(home) ? String(path.dropFirst(home.count + 1)) : location.relativePath
        persist()
        changed(force: true)
    }

    func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        DispatchQueue.main.async { [weak self] in self?.backgroundDone?(); self?.backgroundDone = nil }
    }
}
#endif
