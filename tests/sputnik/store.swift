import Foundation
// Runs DesignStore.swift for real against designs signed by tools/sputnik (tests/sputnik/run.sh).
let base = URL(fileURLWithPath: CommandLine.arguments[1]), pub = CommandLine.arguments[2]
var bad = 0, n = 0
func ok(_ c: Bool, _ what: String) { n += 1; if !c { bad += 1; print("FAIL", what) } }
func read(_ s: String) -> Data { try! Data(contentsOf: base.appendingPathComponent(s)) }
let appFiles = ["index.html": Data("app".utf8), "same.js": Data("shared".utf8)]
let dir = base.appendingPathComponent("phone")
try? FileManager.default.removeItem(at: dir)
func start(_ files: [String: Data] = appFiles, engine: Int = 1) -> DesignStore { DesignStore(dir: dir, keys: [pub], engine: engine, bundledList: Array(files.keys)) { files[$0] } }
func why(_ f: () throws -> Void) -> DesignError? { do { try f(); return nil } catch { return error as? DesignError } }
func fetch(_ s: DesignStore, _ i: DesignInfo) throws {
    if !s.has(i.manifest) { try s.put(read("site/files/\(i.manifest)"), as: i.manifest) }
    for p in try s.missing(i) { try s.put(read("site/files/\(p)"), as: p) }
    try s.installed(i)
}
func design(_ s: DesignStore, _ k: String) -> DesignInfo { s.feed!.designs.first { $0.key == k }! }

var s = start()
ok(s.serve("index.html") == appFiles["index.html"], "the app's own design at first"); ok(s.serve("nope.js") == nil, "unknown file")
ok(why { try s.take(read("feed-stranger.json")) } == .signature, "another key is refused")
ok(why { try s.take(read("feed-changed.json")) } == .signature, "a changed list is refused")
ok((try? s.take(read("feed1.json"))) == true, "our list is taken"); ok((try? s.take(read("feed1.json"))) == false, "the same list changes nothing")
let a1 = design(s, "a.1")
ok(why { try s.choose("a.1") } != nil, "can't open what isn't here")
ok(why { try s.put(Data("evil".utf8), as: a1.manifest) } != nil, "a wrong file is refused")
try s.put(read("site/files/\(a1.manifest)"), as: a1.manifest)
let left = try s.missing(a1); ok(left.count == 2, "a file the app has isn't downloaded: \(left.count)")
ok(why { try s.installed(a1) } != nil, "not installed while files are missing")
try fetch(s, a1); try s.choose("a.1")
ok(s.serve("index.html") == Data("design a1".utf8), "the design is served"); ok(s.serve("same.js") == Data("shared".utf8), "shared file"); ok(s.serve("gone.js") == nil, "a file it doesn't have is not taken from the app")
// opens twice without success, then back
ok(!s.opening(), "first try"); s = start(); ok(s.state.current == "a.1", "remembered"); ok(!s.opening(), "second try"); s = start(); ok(s.opening(), "third time: given up"); ok(s.state.current == "built-in" && s.state.failed["a.1"] != nil, "back to the app's own")
ok(s.serve("index.html") == appFiles["index.html"], "and that is served")
// again by hand, works, becomes good; the next one crashes and falls back to it, not to the built-in one
try s.choose("a.1"); ok(s.state.failed["a.1"] == nil, "a second chance"); s.opening(); s.opened(); ok(s.state.good == "a.1", "good now")
ok((try? s.take(read("feed2.json"))) == true, "newer list"); ok(why { try s.take(read("feed1.json")) } == .old, "the older list is refused")
ok(s.newer?.key == "a.2", "a newer version of what is open"); ok(!s.fresh.contains { $0.key == "future.1" }, "one that needs a newer app isn't offered")
ok(why { try fetch(s, design(s, "future.1")) } == .engine, "nor installed")
try fetch(s, design(s, "b.1")); try s.choose("b.1"); ok(s.state.previous == "a.1", "previous"); s.opening(); ok(s.stepBack("crash"), "steps back"); ok(s.state.current == "a.1", "to the good one")
// three quick crashes of a good design
s.opening(); s.opening(); s.opening(); ok(s.opening(), "a good one that stops opening is left too"); ok(s.state.current == "built-in", "to the app's own"); ok(!s.stepBack("x"), "the app's own can't be left")
for _ in 0..<9 { ok(!s.opening(), "the app's own always opens") }
// works without the app's files after the app is updated
try s.choose("a.1"); s.opening(); s.opened(); s = start(["index.html": Data("app 2".utf8)]); ok(s.state.current == "a.1" && s.serve("same.js") == Data("shared".utf8), "survives an update of the app")
// a file vanishes
try! FileManager.default.removeItem(at: dir.appendingPathComponent("files/\(try s.manifest(a1).files["index.html"]!)")); s = start(); ok(s.state.current == "built-in", "a lost file: not opened")
ok(s.feed != nil, "the list is remembered without internet"); ok(s.feed?.engine?["lockMotion"] == 0, "engine settings"); ok(s.tool("probe.js") == nil, "tool not here yet")
try fetch(s, design(s, "b.1")); try s.choose("b.1"); s.opening(); s.opened()
ok((try? s.take(read("feed3.json"))) == true && s.mustLeave, "taken back while open"); s.stepBack("taken back"); ok(s.state.current == "built-in", "left"); ok(why { try s.choose("b.1") } != nil, "can't be chosen again"); ok(!s.fresh.contains { $0.key == "b.1" }, "or offered")
s.tidy(); let files = try FileManager.default.contentsOfDirectory(atPath: dir.appendingPathComponent("files").path); s = start(); ok(s.state.current == "built-in", "fine after tidying (\(files.count) files)")
// a damaged state file
try Data("{".utf8).write(to: dir.appendingPathComponent("state.json")); s = start(); ok(s.state.current == "built-in" && s.serve("index.html") != nil, "damaged notes: starts again")
print(bad == 0 ? "\(n) checks passed" : "\(bad) of \(n) FAILED"); exit(bad == 0 ? 0 : 1)
