#!/usr/bin/env python3
"""Offline PRICE read diagnostic. Requires gh, OpenSSL, jq and Bash on Linux.

Run only in a trusted checkout. Replays the workflow's Bash verifier.
Exit 1 if a failed read passes verification or matches an expected jq value,
0 for no reproduction, 2 for failed controls or an unsupported workflow.
Only the local HTTPS fixture sees gh requests. No relay or SSH is executed.
"""
from contextlib import contextmanager
import hashlib
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import re
import ssl
import subprocess
import sys
import tempfile
import threading

from monitor_price_hook_workflow_test import NativeWindowRouting, step_shell


def require(ok, message):
    if not ok:
        raise ValueError(message)


@contextmanager
def endpoint(root, responses):
    cert, key = root / 'cert.pem', root / 'key.pem'
    env = dict(HOME=str(root), PATH='/usr/bin:/bin', GH_CONFIG_DIR=str(root),
               GH_TOKEN='fixture', GH_ENTERPRISE_TOKEN='fixture',
               GH_NO_UPDATE_NOTIFIER='1', SSL_CERT_FILE=str(cert))
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
                    '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1',
                    '-keyout', key, '-out', cert], env=env, cwd=root, check=True,
                   timeout=10, capture_output=True)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(cert, key)

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path not in responses:
                self.send_error(404)
                return
            body, short = responses[self.path]
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body) + int(short)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    with HTTPServer(('127.0.0.1', 0), Handler) as server:
        server.socket = context.wrap_socket(server.socket, server_side=True)
        thread = threading.Thread(target=server.serve_forever, args=(0.05,), daemon=True)
        thread.start()
        try:
            yield f'https://127.0.0.1:{server.server_port}', env
        finally:
            server.shutdown()
            thread.join()


def standing_check():
    shell = step_shell('Publish only from the verified native TOP500 receipt')
    functions = re.findall(r'^verify_standing\(\) \{.*?^\}$', shell, re.M | re.S)
    read = 'gh api "repos/$app/issues/comments/7336465222"'
    call = f'verify_standing "$({read})" >/dev/null'
    require(len(functions) == 1 and shell.count(call) == 1 and 'set -euo pipefail' in shell,
            'review current standing check before replay')
    # Replay captured bytes and status together. End immediately after verification.
    setup = 'set -euo pipefail\napp=fixture\ngh() { cat; return "$status"; }\n' + functions[0] + '\n'
    split = f'grant="$({read})" || exit 1\nverify_standing "$grant" >/dev/null'
    return setup + call, setup + split


def diagnose(root):
    fixture = NativeWindowRouting()
    policy = fixture.standing()
    digest = hashlib.sha256(policy.encode()).hexdigest()

    def response(body):
        return json.dumps(dict(body=body, user=dict(login='pyatkoff', id=226193297),
                               object=dict(sha=fixture.head), updated_at=fixture.handoff_at)).encode()

    valid = response(policy)
    # The incomplete response can still contain a whole JSON value if only
    # trailing JSON whitespace is missing. gh versions may buffer differently.
    padded = valid + b' ' * 128
    responses = {
        '/ok': (valid, False),
        '/ok-padding': (padded, False),
        '/revoked': (response(fixture.standing(state='revoked')), False),
        '/short': (valid[:-1], True),
        '/short-padding': (padded[:-1], True),
    }
    current, split = standing_check()
    masked = False
    with endpoint(root, responses) as (url, env):
        def run(*args, **kwargs):
            return subprocess.run(args, capture_output=True, cwd=root, timeout=5, env=env, **kwargs)

        print(run('gh', '--version', check=True).stdout.decode().splitlines()[0])
        for path, (body, short) in responses.items():
            raw = run('gh', 'api', url + path)
            require((raw.returncode != 0) == short and (not short or b'EOF' in raw.stderr),
                    f'{path} unexpected gh status or failure type')
            require(short or raw.stdout == body, f'{path} incomplete control')
            outcomes = []
            for script in (current, split):
                result = subprocess.run(
                    ['bash', '-c', script], input=raw.stdout, capture_output=True, cwd=root,
                    timeout=5, env=dict(env, standing=digest, status=str(raw.returncode)))
                outcomes.append(result.returncode == 0)
            accepted, checked = outcomes
            print(path, 'gh', raw.returncode, 'bytes', len(raw.stdout), 'accepted', accepted,
                  'split', checked)
            allowed = path in ('/ok', '/ok-padding')
            if short and accepted:
                require(body.startswith(raw.stdout) and raw.stdout.rstrip() == valid,
                        'unexpected bytes passed verification')
            require(checked == allowed, 'split-read control failed')
            require(path == '/short-padding' or accepted == allowed, 'standing control failed')
            masked |= short and accepted
            for field, expected in [('.object.sha', fixture.head), ('.updated_at', fixture.handoff_at)]:
                jq = run('gh', 'api', url + path, '--jq', field)
                matches = jq.stdout.rstrip(b'\n') == expected.encode()
                print(path, field, 'gh', jq.returncode, 'matches', matches)
                require((jq.returncode != 0) == short and (b'EOF' in jq.stderr if short else matches),
                        'jq control failed')
                masked |= short and matches
    return int(masked)


if __name__ == '__main__':
    try:
        with tempfile.TemporaryDirectory() as directory:
            sys.exit(diagnose(Path(directory)))
    except (OSError, ValueError, IndexError, subprocess.SubprocessError) as error:
        print('Inconclusive:', error, file=sys.stderr)
        sys.exit(2)
