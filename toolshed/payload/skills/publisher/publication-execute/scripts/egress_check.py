#!/usr/bin/env python3
"""Deterministic egress leak check for Publisher (stdlib only).

Usage: egress_check.py <request.json> --terms <garden>/.cadence/publisher/private-terms.yaml
                       [--trail <garden>/.cadence/publisher/write-trail.jsonl]

Scans every string of a cadence-publication-request-v1 request or a JSON package card (title,
labels, fields and field names, media ids, file names and alt text, any other string) and every
referenced text file (content, text media, package payloads) against the garden's private-terms list. Exit 0 prints {"status": "clear", "receipt": ...}; exit 3 prints a
blocked result. Output never contains a term or matched text: only term ids and JSON paths.
No request field, requester or conversation can waive the check; the script has no bypass option.
"""
import argparse
import hashlib
import json
import re
import sys
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

EXIT_CLEAR, EXIT_BLOCKED = 0, 3
SCHEMA = 'cadence-private-terms-v1'
ID = re.compile(r'^[A-Za-z0-9][A-Za-z0-9_.-]*$')
SAFE_KEY = re.compile(r'^[A-Za-z_][A-Za-z0-9_]*$')
ENTRY_KEYS = {'id', 'term', 'regex', 'case_sensitive'}
TOP_KEYS = {'schema', 'terms'}
SIGNAL = {'level': 'red', 'to': 'coordinator'}


class ListInvalid(Exception):
    """Malformed private-terms list. Its detail never contains list text."""


class Unreadable(Exception):
    """A referenced request file is missing, unreadable or does not match its declared hash."""


# ---------- normalization ----------

def _collapse(text):
    return re.sub(r'\s+', ' ', text).strip()


def variants(text, fold):
    """Normalized forms checked for every scanned string: NFKC with collapsed whitespace, and the
    same with format characters (zero-width space/joiners, word joiner, BOM, soft hyphen) removed."""
    base = unicodedata.normalize('NFKC', text)
    stripped = ''.join(ch for ch in base if unicodedata.category(ch) != 'Cf')
    out = []
    for form in (base, stripped):
        form = _collapse(form)
        if fold:
            form = form.casefold()
        if form not in out:
            out.append(form)
    return out


# ---------- private-terms list ----------

def _scalar(raw, line_no):
    raw = raw.strip()
    if raw.startswith('"'):
        try:
            value, end = json.JSONDecoder().raw_decode(raw)
        except ValueError:
            raise ListInvalid(f'line {line_no}: bad double-quoted scalar') from None
        rest = raw[end:].strip()
        if rest and not rest.startswith('#'):
            raise ListInvalid(f'line {line_no}: text after quoted scalar')
        return value
    if raw.startswith("'"):
        i, buf = 1, []
        while i < len(raw):
            if raw[i] == "'":
                if raw[i + 1:i + 2] == "'":
                    buf.append("'")
                    i += 2
                    continue
                rest = raw[i + 1:].strip()
                if rest and not rest.startswith('#'):
                    raise ListInvalid(f'line {line_no}: text after quoted scalar')
                return ''.join(buf)
            buf.append(raw[i])
            i += 1
        raise ListInvalid(f'line {line_no}: unterminated single-quoted scalar')
    raw = re.split(r'\s#', raw, maxsplit=1)[0].strip()
    if raw == '[]':
        return []
    if raw in ('true', 'false'):
        return raw == 'true'
    if raw in ('', 'null', '~'):
        return None
    if raw[0] in '[]{}&*!|>%@`,?:-' or ': ' in raw:
        raise ListInvalid(f'line {line_no}: unsupported plain scalar; quote it')
    return raw


def _pair(text, line_no):
    m = re.match(r'^([A-Za-z_][A-Za-z0-9_]*):(?:\s+(.*))?$', text)
    if not m:
        raise ListInvalid(f'line {line_no}: expected "key: value"')
    return m.group(1), m.group(2)


def parse_yaml_subset(text):
    """The documented subset: top-level `schema:` and `terms:`, terms as a block list of flat maps."""
    doc, terms, item, item_indent = {}, None, None, None
    for line_no, line in enumerate(text.splitlines(), 1):
        if '\t' in line[:len(line) - len(line.lstrip())]:
            raise ListInvalid(f'line {line_no}: tab indentation')
        body = line.strip()
        if not body or body.startswith('#') or body == '---':
            continue
        indent = len(line) - len(line.lstrip(' '))
        if indent == 0:
            key, raw = _pair(body, line_no)
            if key in doc:
                raise ListInvalid(f'line {line_no}: duplicate key')
            if key == 'terms' and (raw is None or raw.strip().startswith('#')):
                terms = doc['terms'] = []
            else:
                doc[key] = _scalar(raw or '', line_no)
            item = None
            continue
        if terms is None or doc.get('terms') is not terms:
            raise ListInvalid(f'line {line_no}: unexpected indentation')
        if body.startswith('- ') or body == '-':
            item = {}
            terms.append(item)
            item_indent = indent + 2
            body = body[2:].strip()
            if not body:
                continue
        elif item is None or indent != item_indent:
            raise ListInvalid(f'line {line_no}: unexpected indentation')
        key, raw = _pair(body, line_no)
        if key in item:
            raise ListInvalid(f'line {line_no}: duplicate key')
        item[key] = _scalar(raw or '', line_no)
    return doc


def load_terms(path):
    """Returns (state, entries, digest). state is 'absent' or 'present'; raises ListInvalid."""
    p = Path(path)
    if not p.exists():
        return 'absent', [], None
    if not p.is_file():
        raise ListInvalid('not a file')
    try:
        data = p.read_bytes()
        text = data.decode('utf-8-sig')
    except (OSError, UnicodeDecodeError):
        raise ListInvalid('unreadable or not UTF-8') from None
    if text.lstrip().startswith('{'):
        try:
            doc = json.loads(text)
        except ValueError as error:
            raise ListInvalid(f'line {getattr(error, "lineno", 0)}: invalid JSON') from None
    else:
        doc = parse_yaml_subset(text)
    if not isinstance(doc, dict) or set(doc) - TOP_KEYS:
        raise ListInvalid('unknown top-level key')
    if 'schema' in doc and doc['schema'] != SCHEMA:
        raise ListInvalid('schema must be ' + SCHEMA)
    raw_terms = doc.get('terms')
    if not isinstance(raw_terms, list):
        raise ListInvalid('terms must be a list')
    entries, seen = [], set()
    for index, raw in enumerate(raw_terms, 1):
        if not isinstance(raw, dict) or set(raw) - ENTRY_KEYS:
            raise ListInvalid(f'entry {index}: unknown key or not a map')
        tid, term = raw.get('id'), raw.get('term')
        regex, case = raw.get('regex', False), raw.get('case_sensitive', False)
        if not isinstance(tid, str) or not ID.match(tid):
            raise ListInvalid(f'entry {index}: id must match {ID.pattern}')
        if tid in seen:
            raise ListInvalid(f'entry {index}: duplicate id')
        seen.add(tid)
        if not isinstance(term, str) or not _collapse(term):
            raise ListInvalid(f'entry {index}: term must be a non-empty string')
        if not isinstance(regex, bool) or not isinstance(case, bool):
            raise ListInvalid(f'entry {index}: regex and case_sensitive must be true or false')
        entry = {'id': tid, 'fold': not case}
        if regex:
            try:
                entry['pattern'] = re.compile(unicodedata.normalize('NFKC', term), 0 if case else re.IGNORECASE)
            except re.error:
                raise ListInvalid(f'entry {index}: invalid regular expression') from None
        else:
            forms = variants(term, not case)
            entry['needles'] = [f for f in forms if f]
        entries.append(entry)
    for index, entry in enumerate(entries, 1):
        if matches(entry, entry['id']):
            raise ListInvalid(f'entry {index}: id contains its own term')
    return 'present', entries, hashlib.sha256(data).hexdigest()


def matches(entry, text):
    if 'pattern' in entry:
        forms = variants(text, False) + (variants(text, True) if entry['fold'] else [])
        return any(entry['pattern'].search(f) for f in forms)
    forms = variants(text, entry['fold'])
    return any(n in f for f in forms for n in entry['needles'])


# ---------- request scanning ----------

def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode('utf-8')


def strings(value, path, key_hit):
    """Yields (location, text) for every string in the request, keys included. A key is shown by
    name only when it is a plain identifier that hits no term; otherwise by its sorted index."""
    if isinstance(value, str):
        yield path, value
    elif isinstance(value, list):
        for i, item in enumerate(value):
            yield from strings(item, f'{path}[{i}]', key_hit)
    elif isinstance(value, dict):
        for i, key in enumerate(sorted(value)):
            shown = f'{path}.{key}' if SAFE_KEY.match(key) and not key_hit(key) else f'{path}{{#{i}}}'
            yield f'{shown}@key', key
            yield from strings(value[key], shown, key_hit)


def file_text(ref, base, required):
    if not isinstance(ref, dict) or not isinstance(ref.get('path'), str):
        if required:
            raise Unreadable()
        return None
    p = Path(ref['path'])
    p = p if p.is_absolute() else base / p
    try:
        data = p.read_bytes()
    except OSError:
        raise Unreadable() from None
    if isinstance(ref.get('sha256'), str) and hashlib.sha256(data).hexdigest() != ref['sha256']:
        raise Unreadable()
    try:
        return data.decode('utf-8-sig')
    except UnicodeDecodeError:
        if required:
            raise Unreadable() from None
        return None


def file_refs(value, path, key_hit):
    """Every {path, sha256} file reference in the document: request content and media, package payloads."""
    if isinstance(value, dict):
        if isinstance(value.get('path'), str) and isinstance(value.get('sha256'), str):
            yield path, value
        for i, key in enumerate(sorted(value)):
            yield from file_refs(value[key], f'{path}.{key}' if SAFE_KEY.match(key) and not key_hit(key) else f'{path}{{#{i}}}', key_hit)
    elif isinstance(value, list):
        for i, item in enumerate(value):
            yield from file_refs(item, f'{path}[{i}]', key_hit)


TEXT_TYPES = re.compile(r'^(text/|application/([\w.+-]*\+)?(json|yaml|xml|x-yaml)\b)')


def scan(request, base, entries):
    key_hit = lambda key: any(matches(e, key) for e in entries)
    texts = list(strings(request, '$', key_hit))
    if request.get('schema') == 'cadence-publication-request-v1' and not isinstance(request.get('content'), dict):
        raise Unreadable()
    for location, ref in file_refs(request, '$', key_hit):
        textual = location == '$.content' or TEXT_TYPES.match(str(ref.get('content_type', '')))
        text = file_text(ref, base, bool(textual))
        if text is not None:
            texts.append((f'{location}@file', text))
    ids, locations = set(), set()
    for location, text in texts:
        for entry in entries:
            if matches(entry, text):
                ids.add(entry['id'])
                locations.add(location)
    return sorted(ids), sorted(locations)


# ---------- result and trail ----------

def blocked(reason, **extra):
    return {'status': reason, **extra, 'signal': {**SIGNAL, 'reason': reason}}


def trail_entry(request, result, locations):
    def safe(value, location):
        hidden = any(loc == location or loc.startswith(location + '.') for loc in locations)
        return '[withheld]' if hidden else value
    req = request if isinstance(request, dict) else {}
    requester = req.get('requester') if isinstance(req.get('requester'), dict) else {}
    intent = req.get('intent') if isinstance(req.get('intent'), dict) else {}
    return {
        'at': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'request_id': safe(req.get('request_id'), '$.request_id'),
        'caller': {'role': safe(requester.get('role'), '$.requester.role')},
        'intent': safe(intent.get('action'), '$.intent.action'),
        'outcome': 'blocked',
        'reason': result['status'],
        'term_ids': result.get('term_ids', []),
        'signal': result['signal'],
    }


def run(args):
    request = None
    try:
        request = json.loads(Path(args.request).read_text(encoding='utf-8-sig'))
        if not isinstance(request, dict):
            raise ValueError
    except (OSError, ValueError):
        return blocked('request_invalid'), request, []
    try:
        state, entries, digest = load_terms(args.terms)
    except ListInvalid as error:
        return blocked('terms_list_invalid', detail=str(error)), request, []
    try:
        ids, locations = scan(request, Path(args.request).resolve().parent, entries)
    except Unreadable:
        return blocked('content_unreadable', terms_list=state), request, []
    if ids:
        return blocked('private_term_blocked', term_ids=ids, locations=locations, terms_list=state), request, locations
    terms_ref = 'sha256:' + digest if digest else 'absent'
    receipt = 'sha256:' + hashlib.sha256(canonical(request) + b'\n' + terms_ref.encode('ascii')).hexdigest()
    result = {'status': 'clear', 'receipt': receipt, 'terms_list': state}
    if digest:
        result['terms_sha256'] = terms_ref
    return result, request, []


def main(argv):
    parser = argparse.ArgumentParser(description='Publisher egress leak check (no bypass option).')
    parser.add_argument('request')
    parser.add_argument('--terms', required=True)
    parser.add_argument('--trail')
    args = parser.parse_args(argv)
    try:
        result, request, locations = run(args)
        if result['status'] != 'clear' and args.trail:
            with open(args.trail, 'a', encoding='utf-8', newline='\n') as trail:
                trail.write(json.dumps(trail_entry(request, result, locations), ensure_ascii=False, sort_keys=True) + '\n')
            result['trail'] = 'appended'
    except Exception:  # never print a traceback: it could carry request or list text
        result = blocked('check_failed')
    sys.stdout.write(json.dumps(result, ensure_ascii=False, sort_keys=True) + '\n')
    return EXIT_CLEAR if result['status'] == 'clear' else EXIT_BLOCKED


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
