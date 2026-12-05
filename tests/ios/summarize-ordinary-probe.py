import json
import math
import statistics
import sys
from collections import defaultdict
from pathlib import Path


def distribution(values):
    if not values:
        return {"n": 0}
    values = sorted(values)
    result = {
        "n": len(values), "min": values[0], "median": statistics.median(values),
        "max": values[-1], "sd": statistics.pstdev(values),
    }
    for p in (75, 90, 95):
        result[f"p{p}"] = values[math.ceil(p / 100 * len(values)) - 1]
    return {key: round(value, 1) for key, value in result.items()}


def summarize(results, server):
    cohorts = defaultdict(list)
    requests = defaultdict(dict)
    for line in server.splitlines():
        if line.startswith("ORDINARY_HTTP "):
            _, trial, event, stamp = line.split()
            requests[trial].setdefault(event, float(stamp))
    for line in results.splitlines():
        if line.startswith("ORDINARY_PROBE "):
            row = json.loads(line.removeprefix("ORDINARY_PROBE "))
            key = row["group"]
            cohorts[key].append(row)
            if key in ("fresh-view", "warm-document", "warm-reload"):
                delay = 100 if row["iteration"] % 2 == 0 else 400
                cohorts[f"{key}-{delay}ms-media"].append(row)
    output = {}
    for cohort, trials in cohorts.items():
        times = defaultdict(list)
        statuses = defaultdict(int)
        for trial in trials:
            tap = trial["tap"]
            statuses[trial["status"]] += 1
            segments = {
                **trial.get("native", {}),
                **trial.get("stages", {}),
                **requests[f"{trial['group']}-{trial['iteration']}"],
            }
            for key, epoch in segments.items():
                if epoch >= tap - 1 and (key != "firstFrame" or trial["status"] == "frame"):
                    times[key].append(max(0, epoch - tap))
            boundaries = {
                "tap-to-native-start": (tap, segments.get("navigationStart")),
                "native-start-to-headers": (segments.get("navigationStart"), segments.get("response")),
                "headers-to-commit": (segments.get("response"), segments.get("navigationCommit")),
                "observer-to-document-ready": (segments.get("observer"), segments.get("domReady")),
                "source-to-media-request": (segments.get("source"), segments.get("media-request")),
                "media-request-to-headers": (segments.get("media-request"), segments.get("media-headers")),
                "media-headers-to-canplay": (segments.get("media-headers"), segments.get("canplay")),
                "canplay-to-first-frame": (segments.get("canplay"), segments.get("firstFrame")),
            }
            for name, (start, end) in boundaries.items():
                if start is not None and end is not None and end >= start >= tap - 1:
                    times[name].append(end - start)
        frames = times["firstFrame"]
        output[cohort] = {
            "trials": len(trials), "outcomes": dict(statuses),
            "ad-observed": sum(bool(trial.get("adObserved")) for trial in trials),
            "thresholds-percent-of-attempts": {
                f"{seconds}s": round(100 * sum(t <= seconds * 1000 for t in frames) / len(trials), 1)
                for seconds in (1, 2, 3, 5)
            },
            "measured-ms": {key: distribution(times[key]) for key in sorted(times)},
        }
    return output


if __name__ == "__main__":
    files = [Path(path).read_text(encoding="utf-8") for path in sys.argv[1:]]
    print(json.dumps(summarize(*files), indent=2))
