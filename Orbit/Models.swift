import Foundation

// A song as the desktop sends it (worker/source_worker.py). Fields are optional wherever the catalogue can leave them out.
struct ArtistRef: Codable, Hashable {
    var name: String?
    var id: String?
}

struct Track: Codable, Identifiable, Hashable {
    let id: String
    var title: String
    var artists: [ArtistRef]?
    var album: String?
    var albumId: String?
    var duration: Double?
    var explicit: Bool?
    var art: String?
    var kind: String?
    var source: String?

    var artistLine: String { (artists ?? []).compactMap { $0.name }.filter { !$0.isEmpty }.joined(separator: ", ") }
    var artURL: URL? { art.flatMap { URL(string: $0) } }
}
