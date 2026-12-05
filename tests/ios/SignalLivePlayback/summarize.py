"""Summarize public YouTube WKWebView samples without counting non-frames as latency."""
import argparse
from collections import Counter, defaultdict
import json
import math
from pathlib import Path
import statistics


def distribution(values):
    if not values:
        return {"n": 0}
    values = sorted(values)
    return {"n": len(values), "min": round(values[0], 1), "median": round(statistics.median(values), 1),
            **{f"p{p}": round(values[math.ceil(len(values) * p / 100) - 1], 1) for p in (75, 90, 95)},
            "max": round(values[-1], 1), "sd": round(statistics.pstdev(values), 1)}


def samples(path):
    records = {}
    # Logs are a fallback. Attachments take precedence and deduplicate the same trial.
    log = path / "xcodebuild.log"
    if log.is_file():
        for line in log.read_text(encoding="utf-8", errors="replace").splitlines():
            if "SIGNAL_LIVE_ROW " not in line:
                continue
            try:
                row, _ = json.JSONDecoder().raw_decode(line.split("SIGNAL_LIVE_ROW ", 1)[1])
            except ValueError:
                continue
            records[key(row)] = row
    for file in (path / "rows").glob("*.json"):
        row = json.loads(file.read_text(encoding="utf-8"))
        records[key(row)] = row
    return list(records.values())


def key(row):
    return tuple(row[name] for name in ("arm", "route", "video", "repetition"))


def cohort(row):
    if row["route"] != "search":
        return "watch-control"
    return "selection-plus-play" if row.get("playIssued") else "selection-only"


def valid_ms(timestamp, origin):
    if isinstance(timestamp, (int, float)) and isinstance(origin, (int, float)) and 0 <= timestamp - origin <= 90_000:
        return timestamp - origin
    return None


def analyze(rows):
    groups = defaultdict(list)
    for row in rows:
        groups[row["arm"], cohort(row)].append(row)
    summary = {}
    matched = {}
    for (arm, route), entries in sorted(groups.items()):
        exact = []
        phases = defaultdict(list)
        exposed_statuses = Counter()
        request_types = Counter()
        for row in entries:
            snap = row.get("snapshot", {})
            events = row.get("events", [])
            trusted = [event for event in events if event.get("type") == "trusted"]
            timestamp = trusted[0].get("at") if trusted else None
            origin = trusted[0].get("pointer", timestamp) if trusted else None
            frame = row.get("frame") or {}
            elapsed = valid_ms(frame.get("at"), origin)
            if row.get("outcome") == "frame" and elapsed is not None:
                exact.append(elapsed)
                if route != "watch-control":
                    matched.setdefault((route, row["video"], row["repetition"]), {})[arm] = elapsed
            boundaries = {**snap.get("stages", {}), **frame.get("stages", {})}
            boundaries["documentResponse"] = snap.get("pageResponse")
            for event in row.get("transport", []):
                boundaries[event["event"]] = event.get("at")
            for request in snap.get("requests", []):
                kind = request["kind"]
                if valid_ms(request.get("start"), origin) is None:
                    continue
                request_types[kind] += 1
                if isinstance(request.get("status"), int):
                    exposed_statuses[str(request["status"])] += 1
                for suffix, field in (("start", "start"), ("headers", "firstByte"), ("end", "end")):
                    if isinstance(request.get(field), (int, float)):
                        boundaries.setdefault(f"{kind}:{suffix}", request[field])
            for name, at in boundaries.items():
                elapsed = valid_ms(at, origin)
                if elapsed is not None:
                    phases[name].append(elapsed)
            for name, start in [("ad-to-content", boundaries.get("adFrame")),
                                ("last-trusted-touch-to-frame", trusted[-1].get("pointer", trusted[-1].get("at")) if trusted else None)]:
                elapsed = valid_ms(frame.get("at"), start)
                if elapsed is not None:
                    phases[name].append(elapsed)
        summary[f"{arm}/{route}"] = {
            "attempts": len(entries), "outcomes": dict(Counter(row["outcome"] for row in entries)),
            "trustedAttempts": sum(bool(row.get("firstClick")) for row in entries),
            "latencyMs": distribution(exact),
            "withinPercent": {f"{seconds}s": round(100 * sum(x <= 1_000 * seconds for x in exact) / len(entries), 1)
                              for seconds in (1, 2, 3, 5, 10)},
            "tapToPhaseMs": {name: distribution(values) for name, values in sorted(phases.items())},
            "observedRequestTypes": dict(request_types), "observableHTTPStatuses": dict(exposed_statuses),
        }
    comparisons = {}
    for route in ("selection-only", "selection-plus-play"):
        pairs = [entry for key, entry in matched.items() if key[0] == route and {"plain", "pristine", "signal51"} <= entry.keys()]
        comparisons[route] = {"matchedTriples": len(pairs), "deltaAgainstPlainMs": {
            arm: distribution([sample[arm] - sample["plain"] for sample in pairs]) for arm in ("pristine", "signal51")}}
    return {"attempts": len(rows), "groups": summary, "matchedComparisons": comparisons}


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("artifact", type=Path)
    print(json.dumps(analyze(samples(cli.parse_args().artifact)), indent=2))
