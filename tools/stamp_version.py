#!/usr/bin/env python3
"""Writes version.json: one short code for the staff app and one for the members app.
Each code changes only when a file that app loads changes, so members aren't asked to
refresh for a staff-only update. js/update.js compares it with the code the open app started with.
Runs by itself before each commit once the hook is on:  git config core.hooksPath tools/git-hooks"""
import hashlib, json, pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
def code(page):
    html = (root / page).read_text('utf-8')
    files = [page] + [f for f in re.findall(r'(?:src|href)="((?:js|css)/[^"?]+)"', html)]
    h = hashlib.sha256()
    for f in files: h.update(f.encode() + b'\0' + (root / f).read_bytes())
    return h.hexdigest()[:12]
out = json.dumps({'staff': code('app.html'), 'member': code('member.html')}) + '\n'
p = root / 'version.json'
if not p.exists() or p.read_text() != out: p.write_text(out)
print(out.strip())
