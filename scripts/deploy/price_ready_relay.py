"""Independent READY writer/receipt reader transport; no native receipt input."""
import datetime
import hashlib
import json
import os
import re
import subprocess
import sys
from urllib.error import URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

BUNDLE = "c43d0a0e842fc69f63393cbcc6fa8943e08477abf4a8999e6c7f81b6d280c2b0"
PREDECESSOR = "e09bf4e58602ef823c3766a24c23396ff7ffbb043032a71152a54d5d51e44c92"
REPO = "pyatkoff/poisk-turov-test"
HOOK = "/var/www/anytoour/data/www/anytoour.ru/data/monitor-price-hook.php"
RECORDS = {
    "main": ("poisk-turov-test/git/ref/heads/main", ("object",)),
    "handoff": ("max-search-bot/issues/comments/7336465222", ("id", "issue_url", "user", "updated_at", "body")),
}
PREFIX = "PRICE_AUTHORITY_REQUEST "
READY = "PRICE_READY_POLICY "
ROUTE_HANDOFF_ID = 7336465222
READY_HANDOFF_ID = 8109308982
AUTHORITY_ISSUE = "https://api.github.com/repos/pyatkoff/max-search-bot/issues/1142"
ROUTE_PREFIXES = ("PRICE_NATIVE_FEED55 ", "PRICE_NATIVE_TELEGRAM ")


class RejectRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def validate_context(env, mode):
    head = env.get("GITHUB_SHA", "")
    require(mode in ("write", "verify")
            and env.get("GITHUB_REPOSITORY") == REPO
            and env.get("GITHUB_REF") == "refs/heads/main"
            and env.get("GITHUB_RUN_ATTEMPT") == "1"
            and env.get("GITHUB_EVENT_NAME") in ("schedule", "workflow_dispatch")
            and env.get("GITHUB_ACTOR") == "pyatkoff"
            and re.fullmatch(r"[a-f0-9]{40}", head)
            and re.fullmatch(r"[A-Za-z0-9_.:-]+", env.get("DEPLOY_HOST", ""))
            and not env["DEPLOY_HOST"].startswith("-")
            and re.fullmatch(r"[A-Za-z0-9_-]+", env.get("DEPLOY_USER", "")),
            "READY_CONTEXT_INVALID")
    return head


def select_policy(record, now):
    user = record.get("user") or {}
    require(user.get("login") == "pyatkoff" and user.get("id") == 226193297,
            "READY_POLICY_OWNER")
    lines = [line for line in record.get("body", "").split("\n") if line.startswith(READY)]
    if not lines:
        return None
    require(len(lines) == 1, "READY_POLICY_DUPLICATE")
    p = json.loads(lines[0][len(READY):])
    require(isinstance(p, dict), "READY_POLICY_INVALID")
    if p.get("state") != "active":
        return None
    expires = p.get("expires_at", "")
    require(isinstance(expires, str) and expires.endswith("Z"), "READY_POLICY_INVALID")
    expiry = datetime.datetime.fromisoformat(expires).timestamp()
    if expiry <= now:
        return None
    return hashlib.sha256(lines[0].encode()).hexdigest()


def fetch_record(path, fields, token):
    request = Request("https://api.github.com/repos/pyatkoff/" + path,
                      headers={"Authorization": "Bearer " + token,
                               "Accept": "application/vnd.github+json",
                               "Cache-Control": "no-cache"})
    with build_opener(RejectRedirect()).open(request, timeout=6) as response:
        raw = response.read(1048577)
    require(len(raw) <= 1048576, "READY_AUTHORITY_SIZE")
    data = json.loads(raw)
    return {field: data[field] for field in fields}


def merge_handoff(route, policy):
    # The legacy route handoff hit GitHub's 65,536-character limit. Never
    # truncate or rewrite it. READY policy has its own exact owner comment.
    for record, identity in ((route, ROUTE_HANDOFF_ID), (policy, READY_HANDOFF_ID)):
        user = record.get("user") or {}
        require(record.get("id") == identity and record.get("issue_url") == AUTHORITY_ISSUE
                and user.get("login") == "pyatkoff" and user.get("id") == 226193297
                and isinstance(record.get("body"), str), "READY_POLICY_OWNER")
    old_lines = route["body"].split("\n")
    policy_lines = policy["body"].split("\n")
    # Reject ambiguous redirection: only the new comment can grant READY,
    # only the original comment can grant the existing route scope.
    require(not any(line.startswith(READY) for line in old_lines)
            and not any(line.startswith(ROUTE_PREFIXES) for line in policy_lines),
            "READY_POLICY_RESOURCE_CONFLICT")
    return {"user": policy["user"], "updated_at": policy["updated_at"],
            "body": "\n".join(
                [line for line in old_lines if line.startswith(ROUTE_PREFIXES)]
                + [line for line in policy_lines if line.startswith(READY)])}


def read_record(name, token):
    require(name in RECORDS, "READY_AUTHORITY_RESOURCE")
    path, fields = RECORDS[name]
    if name != "handoff":
        return fetch_record(path, fields, token)
    route = fetch_record(path, fields, token)
    policy = fetch_record(f"max-search-bot/issues/comments/{READY_HANDOFF_ID}", fields, token)
    return merge_handoff(route, policy)


def remote_command(mode, head, policy=None, bundle=BUNDLE):
    require(re.fullmatch(r"[a-f0-9]{40}", head) and re.fullmatch(r"[a-f0-9]{64}", bundle), "READY_PIN_INVALID")
    if mode == "write":
        require(isinstance(policy, str) and re.fullmatch(r"[a-f0-9]{64}", policy), "READY_POLICY_INVALID")
        command = f"--ready-write '{head}' '{policy}'"
    elif mode == "verify":
        require(policy is None, "READY_VERIFY_NO_AUTHORITY")
        command = "--verify-ready"
    else:
        raise ValueError("READY_MODE_INVALID")
    return (f"test -f '{HOOK}' && test ! -L '{HOOK}' && "
            f"test \"$(realpath '{HOOK}')\" = '{HOOK}' || exit 2; "
            f"installed=$(sha256sum '{HOOK}' | cut -d' ' -f1) || exit 2; "
            f"if test \"$installed\" = '{PREDECESSOR}'; then printf '%s\\n' 'PRICE_READY_SKIPPED predecessor_awaiting_activation'; exit 0; fi; "
            f"test \"$installed\" = '{bundle}' && "
            "env -u ANYTOUR_MONITOR_COLLECTION_STARTED_AT -u ANYTOUR_MONITOR_COLLECTOR_RUN_ID "
            f"/usr/bin/php '{HOOK}' {command}")


def run(mode, env=os.environ, reader=read_record):
    head = validate_context(env, mode)
    token = env["GH_TOKEN"]
    require(reader("main", token)["object"]["sha"] == head, "READY_MAIN_MOVED")
    policy = None
    if mode == "write":
        policy = select_policy(reader("handoff", token), datetime.datetime.now(datetime.timezone.utc).timestamp())
        if policy is None:
            print("PRICE_READY_SKIPPED policy_inactive")
            return 0
    target = env["DEPLOY_USER"] + "@" + env["DEPLOY_HOST"]
    temp = env["RUNNER_TEMP"]
    options = ["-i", temp + "/price_key", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
               "-o", "UserKnownHostsFile=" + temp + "/price_known", "-o", "ConnectTimeout=15",
               "-o", "ServerAliveInterval=20", "-o", "ServerAliveCountMax=3"]
    with subprocess.Popen(["ssh", *options, target, remote_command(mode, head, policy)],
                          text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE, bufsize=1) as child:
        result = None
        predecessor_skip = False
        for line in child.stdout:
            if line.startswith(PREFIX):
                require(mode == "write", "READY_VERIFY_REQUESTED_AUTHORITY")
                try:
                    name = line.removeprefix(PREFIX).strip()
                    require(name in RECORDS, "READY_AUTHORITY_RESOURCE")
                    child.stdin.write(json.dumps(reader(name, token), separators=(",", ":")) + "\n")
                    child.stdin.flush()
                except (URLError, OSError, ValueError, KeyError, TypeError):
                    child.stdin.close()
                    for tail in child.stdout:
                        if not tail.startswith(PREFIX):
                            print(tail, end="", flush=True)
                    child.wait()
                    raise SystemExit("PRICE_READY_AUTHORITY_STOP")
                continue
            if line.strip() == "PRICE_READY_SKIPPED predecessor_awaiting_activation":
                predecessor_skip = True
            if line.startswith("MONITOR_POST_FEED_RESULT="):
                require(result is None and len(line.encode()) <= 1048576, "READY_RESULT_SHAPE")
                result = json.loads(line.split("=", 1)[1])
            print(line, end="", flush=True)
        child.stdin.close()
        status = child.wait()
    if result is None:
        return 0 if status == 0 and predecessor_skip else status or 2
    require(result.get("native_receipt_read") is False
            and all(result.get(k) == 0 for k in ("new_posts", "supplier_calls", "site_writes")),
            "READY_RESULT_SCOPE")
    if status == 2 and result.get("error") == "hook_already_running":
        print("PRICE_READY_SKIPPED writer_or_verifier_busy")
        return 0
    if status == 0:
        require(result.get("ok") is True
                and result.get("mode") == ("independent_ready_publication" if mode == "write" else "telegram_ready_verification"),
                "READY_RESULT_UNVERIFIED")
    return status


if __name__ == "__main__":
    try:
        require(len(sys.argv) == 2, "READY_ARGUMENTS")
        sys.exit(run(sys.argv[1]))
    except (ValueError, KeyError, TypeError, URLError, OSError) as exc:
        # Never output API responses, credentials or arbitrary exception content.
        reason = str(exc)
        print(reason if re.fullmatch(r"READY_[A-Z_]{1,60}", reason) else "PRICE_READY_RELAY_REFUSED", file=sys.stderr)
        sys.exit(2)
