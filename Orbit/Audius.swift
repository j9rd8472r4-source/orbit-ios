import Foundation

struct Track: Identifiable, Hashable {
    let id: String
    let title: String
    let artist: String
    let artURL: URL?
    let duration: Double

    // Audius answers this with a redirect to the audio file; AVPlayer follows it.
    var streamURL: URL { URL(string: "https://api.audius.co/v1/tracks/\(id)/stream?app_name=orbit")! }
}

// Audius is a free, public catalogue of artist-uploaded music with an open API (the desktop app uses it as a secondary source too).
// This is the test app's only source: it needs no server. A "home server" source for the YouTube Music catalogue comes later.
enum Audius {
    static func search(_ query: String) async throws -> [Track] {
        var parts = URLComponents(string: "https://api.audius.co/v1/tracks/search")!
        parts.queryItems = [
            URLQueryItem(name: "query", value: query),
            URLQueryItem(name: "limit", value: "20"),
            URLQueryItem(name: "app_name", value: "orbit"),
        ]
        let (data, response) = try await URLSession.shared.data(from: parts.url!)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        let items = try JSONDecoder().decode(Reply.self, from: data).data
        return items.filter { $0.is_streamable ?? true }.map { item in
            Track(id: item.id,
                  title: item.title,
                  artist: item.user?.name ?? "Unknown artist",
                  artURL: (item.artwork?.medium ?? item.artwork?.small).flatMap { URL(string: $0) },
                  duration: item.duration ?? 0)
        }
    }

    private struct Reply: Decodable { let data: [Item] }
    private struct Item: Decodable {
        let id: String
        let title: String
        let duration: Double?
        let is_streamable: Bool?
        let user: User?
        let artwork: Artwork?
    }
    private struct User: Decodable { let name: String? }
    private struct Artwork: Decodable {
        let small: String?
        let medium: String?
        enum CodingKeys: String, CodingKey { case small = "150x150", medium = "480x480" }
    }
}
