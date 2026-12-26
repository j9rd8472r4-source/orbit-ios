import Foundation
var bad = 0
func t(_ a: String, _ b: String) { let c = Redact.clean(a); if c != b { bad += 1; print("FAIL \(a)\n  got  \(c)\n  want \(b)") } }
t("GET https://rr3.googlevideo.com/videoplayback?ip=1.2.3.4&sig=abc failed", "GET https://rr3.googlevideo.com/videoplayback failed")
t("mail me at a.b@c.com.au now", "mail me at [email] now")
t("orbit.genius.token: Ab12Cd34", "orbit.genius.token: [hidden]"); t(#"{"code":"B3BCTKU47A","x":1}"#, #"{"code":[hidden],"x":1}"#)
t("phone 192.168.1.101:47800 no answer", "phone [address] no answer")
t("artist UClYV6hHlupm_S_ObS1W-DYw, song v9LyuEDiQNM", "artist UClYV6hHlupm_S_ObS1W-DYw, song v9LyuEDiQNM")
t("key AIzaSyA1234567890abcdefghijklmnop", "key [long id]"); t("12:04:33 the file ran dry, 2.5 s after leaving, downloaded, at 83 s", "12:04:33 the file ran dry, 2.5 s after leaving, downloaded, at 83 s")
t("TypeError: undefined is not a function openPlayer@orbit://app/player-term.js:208:12", "TypeError: undefined is not a function openPlayer@orbit://app/player-term.js:208:12")
if Redact.clean("Authorization: Bearer abc.def").contains("abc.def") { bad += 1; print("FAIL bearer leaks") }
let d = Date(timeIntervalSince1970: 1_798_000_000)
let plist = try PropertyListSerialization.data(fromPropertyList: ["ExpirationDate": d, "Name": "x"], format: .xml, options: 0)
if Redact.expiry(in: Data([0x30, 0x82, 1, 2]) + plist + Data([0, 1, 2])) != d { bad += 1; print("FAIL expiry") }
if Redact.expiry(in: Data("nothing".utf8)) != nil { bad += 1; print("FAIL no expiry") }
print(bad == 0 ? "redact fine" : "\(bad) FAILED"); exit(bad == 0 ? 0 : 1)
