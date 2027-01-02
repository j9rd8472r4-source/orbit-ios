import Foundation
// A real library through the backup and back: backup <library.json>
var bad = 0; func ok(_ c: Bool, _ w: String) { if !c { bad += 1; print("FAIL", w) } }
func same(_ a: Any, _ b: Any) -> Bool { let j = { try! JSONSerialization.data(withJSONObject: [$0], options: .sortedKeys) }; return j(a) == j(b) }
var lib = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))) as! [String: Any]
lib["pc"] = ["host": "1.2.3.4", "code": "SECRETCODE"]; lib["offlineAll"] = true; lib["v"] = 1
if var p = lib["playlists"] as? [[String: Any]], !p.isEmpty { p[0]["cover"] = "data:image/jpeg;base64,/9j/é漢"; lib["playlists"] = p }
let s = String(data: try JSONSerialization.data(withJSONObject: lib), encoding: .utf8)!
let d = LibraryFile.pack(library: s, page: ["orbit.fit.v2": "{}", "orbit.genius.token": "SECRETTOKEN", "libSort": "recent"], app: "Orbit", at: Date())!
let text = String(data: d, encoding: .utf8)!; ok(!text.contains("SECRET"), "logins are in the backup")
let a = LibraryFile.open(d, forTests: false)!, t = LibraryFile.open(d, forTests: true)!
let back = try JSONSerialization.jsonObject(with: Data(a.library.utf8)) as! [String: Any], test = try JSONSerialization.jsonObject(with: Data(t.library.utf8)) as! [String: Any]
for k in lib.keys where !["pc", "base", "outbox", "pcCursor2", "cache"].contains(k) { ok(same(lib[k]!, back[k] ?? 0), "\(k) changed") }
ok(back["pc"] == nil && back["offlineAll"] != nil && test["offlineAll"] == nil, "what stays out"); ok(a.page == ["orbit.fit.v2": "{}", "libSort": "recent"], "settings"); ok(a.summary == LibraryFile.summary(lib), "summary")
ok(LibraryFile.open(Data("{}".utf8), forTests: false) == nil && LibraryFile.open(Data([1, 2]), forTests: false) == nil, "other files are refused")
print(a.summary.text, "\(d.count / 1000) KB", bad == 0 ? "backup fine" : "FAILED"); exit(bad == 0 ? 0 : 1)
