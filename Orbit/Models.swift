import Foundation

// The desktop app's JSON shapes (worker/source_worker.py, main/db.js, main/home.js). Fields are optional
// wherever the catalogue can leave them out, so one odd item never breaks a whole screen.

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
    var firstArtistId: String? { artists?.first(where: { $0.id != nil })?.id }
}

// A year arrives as "2023" from some calls and 2023 from others.
struct FlexString: Codable, Hashable {
    let value: String
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let s = try? c.decode(String.self) { value = s }
        else if let d = try? c.decode(Double.self) { value = String(Int(d)) }
        else { value = "" }
    }
    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(value)
    }
}

// Artists, albums, mixes, charts and news items share this loose shape.
struct Card: Codable, Hashable {
    var id: String?
    var title: String?
    var name: String?
    var subtitle: String?
    var art: String?
    var image: String?
    var link: String?
    var source: String?
    var year: FlexString?
    var artists: [String]?
    var tracks: [Track]?

    var display: String { title ?? name ?? "" }
    var artURL: URL? {
        let s = (art?.isEmpty == false) ? art : image
        return s.flatMap { URL(string: $0) }
    }
}

struct Shelf: Decodable, Identifiable {
    let id: String
    let kind: String          // tracks | mixes | albums | playlists | news
    let title: String
    let tracks: [Track]
    let cards: [Card]

    enum CodingKeys: String, CodingKey { case id, kind, title, items }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        kind = (try? c.decode(String.self, forKey: .kind)) ?? ""
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        if kind == "tracks" {
            tracks = (try? c.decode([Track].self, forKey: .items)) ?? []
            cards = []
        } else {
            cards = (try? c.decode([Card].self, forKey: .items)) ?? []
            tracks = []
        }
    }
}

struct HomeFeed: Decodable {
    let shelves: [Shelf]
}

struct SearchResult: Decodable {
    var songs: [Track] = []
    var artist: Card?
    var artists: [Card] = []
    var albums: [Card] = []

    enum CodingKeys: String, CodingKey { case songs, artist, artists, albums }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        songs = (try? c.decode([Track].self, forKey: .songs)) ?? []
        artist = try? c.decode(Card.self, forKey: .artist)
        artists = (try? c.decode([Card].self, forKey: .artists)) ?? []
        albums = (try? c.decode([Card].self, forKey: .albums)) ?? []
    }
}

struct ArtistPage: Decodable {
    let id: String
    let name: String?
    let art: String?
    let songs: [Track]
    let albums: [Card]
}

struct AlbumPage: Decodable {
    let id: String
    let title: String?
    let artists: [String]?
    let year: FlexString?
    let art: String?
    let tracks: [Track]
}

struct PlaylistSummary: Decodable, Identifiable, Hashable {
    let id: Int
    let name: String
    let count: Int
}

struct PlaylistDetail: Decodable {
    let id: Int?
    let name: String?
    let tracks: [Track]
}
