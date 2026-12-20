#!/usr/bin/env python3
"""Read GitHub issue metadata and report AnyTour journal capacity."""

import argparse
import json
import re
import subprocess
from datetime import datetime, timezone
from pathlib import Path


COMMENT_LIMIT = 2500
PREPARE_AT = 2000
URGENT_AT = 2300
PREPARE_HOURS = 72
URGENT_HOURS = 24


def fetch_issue(repository, number):
    result = subprocess.run(
        ["gh", "api", "--hostname", "github.com", "--method", "GET",
         f"repos/{repository}/issues/{number}"],
        capture_output=True, check=True, timeout=20,
    )
    return json.loads(result.stdout)


def check_journal(repository, number, *, observed_at=None, history=()):
    observed_at = observed_at or datetime.now(timezone.utc)
    result = {
        "repository": repository, "issue": number, "status": "unverified",
        "observed_at": observed_at.isoformat(),
    }
    try:
        issue = fetch_issue(repository, number)
    except (OSError, subprocess.SubprocessError, ValueError):
        return result

    if not isinstance(issue, dict):
        return result
    expected_url = f"https://api.github.com/repos/{repository}".lower()
    repository_url = issue.get("repository_url")
    comments = issue.get("comments")
    if (not isinstance(repository_url, str) or repository_url.lower() != expected_url
            or type(issue.get("number")) is not int or issue["number"] != number
            or type(comments) is not int or comments < 0
            or issue.get("state") not in ("open", "closed")
            or type(issue.get("locked")) is not bool):
        return result

    result.update(comments=comments, remaining=max(0, COMMENT_LIMIT - comments))
    if "pull_request" in issue or issue["state"] == "closed" or issue["locked"]:
        result["status"] = "unavailable"
    elif comments >= COMMENT_LIMIT:
        result["status"] = "full"
    else:
        forecast = forecast_hours(result, observed_at, history)
        if forecast is not None:
            result["forecast_hours"] = round(forecast, 2)
        if comments >= URGENT_AT or (forecast is not None and forecast <= URGENT_HOURS):
            result["status"] = "urgent"
        elif comments >= PREPARE_AT or (forecast is not None and forecast <= PREPARE_HOURS):
            result["status"] = "prepare"
        else:
            result["status"] = "ok"
    return result


def forecast_hours(current, observed_at, history):
    peak_rate = 0.0
    for sample in history:
        if (not isinstance(sample, dict)
                or not isinstance(sample.get("repository"), str)
                or sample["repository"].lower() != current["repository"].lower()
                or type(sample.get("issue")) is not int or sample["issue"] != current["issue"]
                or sample.get("status") not in ("ok", "prepare", "urgent", "full")
                or type(sample.get("comments")) is not int
                or not 0 <= sample["comments"] < current["comments"]):
            continue
        try:
            earlier = datetime.fromisoformat(sample.get("observed_at", ""))
            elapsed_hours = (observed_at - earlier).total_seconds() / 3600
        except (TypeError, ValueError):
            continue
        if 1 <= elapsed_hours <= 24:
            peak_rate = max(peak_rate, (current["comments"] - sample["comments"]) / elapsed_hours)
    return current["remaining"] / peak_rate if peak_rate else None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repository", help="GitHub owner/repository")
    parser.add_argument("issue", type=int, nargs="+", help="issue numbers from the current command gates")
    parser.add_argument("--history", type=Path, help="JSON lines emitted by earlier checks")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-zA-Z0-9-]+/[a-zA-Z0-9_.-]+", args.repository):
        parser.error("repository must be owner/repository")
    if any(number < 1 for number in args.issue):
        parser.error("issue numbers must be positive")
    history = []
    if args.history:
        try:
            with args.history.open(encoding="utf-8") as source:
                history = [json.loads(line) for line in source if line.strip()]
        except (OSError, ValueError) as error:
            parser.error(f"cannot read journal history: {error}")
    observed_at = datetime.now(timezone.utc)
    for number in dict.fromkeys(args.issue):
        print(json.dumps(check_journal(args.repository, number, observed_at=observed_at, history=history)))


if __name__ == "__main__":
    main()
