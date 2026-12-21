#!/usr/bin/env python3
"""Validate immutable Publisher inputs offline. Never runs provider operations."""
import argparse
from datetime import datetime
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import urlsplit

import yaml


class PackageError(ValueError):
    pass


class UniqueLoader(yaml.SafeLoader):
    pass


def unique_mapping(loader, node, deep=False):
    result = {}
    for key_node, value_node in node.value:
        key = loader.construct_object(key_node, deep=deep)
        if not isinstance(key, str) or key in result:
            raise PackageError('mapping keys must be unique strings')
        result[key] = loader.construct_object(value_node, deep=deep)
    return result


UniqueLoader.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, unique_mapping)

WRITES = {
    'change.create': ({'title_payload', 'body_payload', 'base', 'head', 'draft'}, set()),
    'change.update': (set(), {'title_payload', 'body_payload'}),
    'change.comment': ({'body_payload'}, set()),
    'change.comment_update': ({'comment_id', 'body_payload'}, set()),
    'comment.add': ({'body_payload'}, set()),
    'comment.update': ({'comment_id', 'body_payload'}, set()),
    'evidence.upload': ({'file_payload', 'source_revision'}, set()),
    'branch.push': ({'branch', 'commit'}, set()),
    'change.tag_add': ({'label'}, set()),
    'change.tag_remove': ({'label'}, set()),
    'item.tag': (set(), {'add', 'remove'}),
    'item.assign': ({'assignees'}, set()),
    'change.link_item': ({'item_target'}, set()),
    'change.ready_for_review': ({'expected_head_sha'}, set()),
    # Publisher sole-writer vocabulary: every tracker, board, label, review, merge and release write.
    'item.create': ({'type', 'title_payload', 'body_payload'},
                    {'labels', 'assignees', 'fields', 'status', 'transition_ref', 'parent_target'}),
    'item.update': (set(), {'title_payload', 'body_payload', 'fields'}),
    'item.set_status': ({'status', 'transition_ref'}, set()),
    'item.close': ({'reason', 'transition_ref'}, set()),
    'item.reopen': ({'transition_ref'}, set()),
    'item.link': ({'relation', 'item_target'}, set()),
    'board.add_item': ({'board'}, set()),
    'taxonomy.ensure_labels': ({'labels'}, set()),
    'change.review': ({'event', 'expected_head_sha', 'body_payload'}, set()),
    'change.merge': ({'expected_head_sha', 'method', 'approval_ref'}, set()),
    'release.create': ({'tag', 'title_payload', 'body_payload', 'prerelease', 'target_commitish'}, set()),
}
READS = {
    'env.check_auth', 'item.get', 'item.list', 'item.children', 'comment.list', 'change.list', 'change.get',
    'change.diff', 'change.feedback.comments', 'change.feedback.reviews',
    'change.feedback.threads', 'change.feedback.thread_comments', 'branch.list',
    'evidence.get', 'taxonomy.list_labels', 'board.list_items', 'board.list_fields',
    'release.list', 'release.get',
}
CREATES = {'change.create', 'item.create', 'release.create'}
CLOSE_REASONS = {'completed', 'not_planned', 'duplicate'}
LINK_RELATIONS = {'parent', 'sub_issue', 'blocks', 'blocked_by', 'duplicates'}
REVIEW_EVENTS = {'approve', 'request_changes', 'comment'}
MERGE_METHODS = {'merge', 'squash', 'rebase'}
TAG = re.compile(r'v?[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?\Z')


def action_kind(action):
    if action.startswith(('item.', 'comment.')) or action == 'board.add_item':
        return 'item'
    if action.startswith('branch.'):
        return 'branch'
    if action.startswith('taxonomy.'):
        return 'repository'
    if action.startswith('release.'):
        return 'release'
    return 'change'
RESULT_FIELDS = {'id', 'url', 'head_sha', 'body_sha256', 'content_sha256'}
HASH = re.compile(r'[0-9a-f]{64}\Z')
COMMIT = re.compile(r'[0-9a-f]{40}(?:[0-9a-f]{24})?\Z')
IDENTIFIER = re.compile(r'[A-Za-z0-9][A-Za-z0-9_.:-]*\Z')
READ_ARGUMENTS = {'thread_id', 'branch', 'request_id', 'head', 'comment_id', 'url', 'mode'}

# Writes that replace existing text, and the read on their own target that must expect its live hash.
LIVE_TEXT_READS = {'item.update': 'item.get', 'change.update': 'change.get',
                   'comment.update': 'comment.list', 'change.comment_update': 'change.feedback.comments'}


def live_text_gaps(action, arguments, target, guards):
    """Return the live-text hashes a text-replacing write lacks as guards; [] when none is missing.

    Each replaced text needs a guard read on the write's own target (a comment: the same comment_id)
    whose expect holds that text's current hash, so a text changed since the caller read it is
    refused at execution with live_text_mismatch instead of being overwritten.
    """
    read = LIVE_TEXT_READS.get(action)
    needed = [field for arg, field in (('body_payload', 'body_sha256'), ('title_payload', 'title_sha256'))
              if arg in arguments] if read else []
    if not needed:
        return []
    def fits(guard, field):
        if not (isinstance(guard, dict) and guard.get('action') == read and guard.get('target') == target):
            return False
        if 'comment_id' in arguments and (guard.get('arguments') or {}).get('comment_id') != arguments['comment_id']:
            return False
        value = (guard.get('expect') or {}).get(field)
        if isinstance(value, dict):  # only an earlier verified output of the same hash field
            return set(value) == {'from_operation', 'field'} and value['field'] == field
        return isinstance(value, str) and HASH.fullmatch(value) is not None
    return [field for field in needed if not any(fits(guard, field) for guard in guards)]


def require(condition, message):
    if not condition:
        raise PackageError(message)


def obj(value, required, optional=(), label='object'):
    require(isinstance(value, dict), f'{label} must be a mapping')
    require(set(required) <= value.keys(), f'{label} missing keys: {set(required) - value.keys()}')
    require(value.keys() <= set(required) | set(optional), f'{label} has unknown keys')
    return value


def nonempty(value, label):
    require(isinstance(value, str) and value.strip() and value.strip().lower() not in
            {'null', 'todo', 'tbd'}, f'{label} must be resolved text')
    return value


def strings(value, label, allow_empty=True):
    require(isinstance(value, list) and (allow_empty or value), f'{label} must be a list')
    for item in value:
        nonempty(item, label)
    require(len(value) == len(set(value)), f'{label} contains duplicates')
    return value


def load(path):
    try:
        value = yaml.load(Path(path).read_text(), Loader=UniqueLoader)
        # Reject YAML-only values (timestamps, sets, aliases with cycles) and NaN.
        json.dumps(value, allow_nan=False)
        return value
    except (OSError, yaml.YAMLError, TypeError, ValueError, RecursionError) as exc:
        raise PackageError(f'cannot read JSON-compatible YAML: {path}: {exc}') from exc


def package_digest(package):
    require(isinstance(package, dict), 'package must be a mapping')
    unsigned = {k: v for k, v in package.items() if k != 'package_sha256'}
    return hashlib.sha256(json.dumps(unsigned, sort_keys=True, separators=(',', ':'),
                                     ensure_ascii=False, allow_nan=False).encode()).hexdigest()


def file_digest(path):
    try:
        return hashlib.sha256(Path(path).read_bytes()).hexdigest()
    except OSError as exc:
        raise PackageError(f'cannot read hashed input: {path}: {exc}') from exc


def require_ignored_artifact(path):
    """Reject repository source/config outputs even under a caller-chosen root."""
    path = Path(path).resolve()
    parent = path if path.is_dir() else path.parent
    while not parent.exists():
        parent = parent.parent
    def git(*args):
        try:
            return subprocess.run(['git', '-C', str(parent), *args], capture_output=True,
                                  text=True, timeout=10, check=False)
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise PackageError('cannot verify Git artifact ownership') from exc
    result = git('rev-parse', '--show-toplevel')
    require(result.returncode == 0, 'artifact paths require a containing Git repository and ignored directory')
    repo = Path(result.stdout.strip()).resolve()
    require(path.is_relative_to(repo), 'artifact path escapes containing repository')
    relative = str(path.relative_to(repo))
    require(relative != '.', 'repository root is not an artifact directory')
    # Change -C to the repository root for repository-relative literal pathspecs.
    parent = repo
    tracked = git('ls-files', '--', ':(literal)' + relative)
    require(tracked.returncode == 0 and not tracked.stdout.strip(), 'artifact path contains tracked source files')
    ignored = git('check-ignore', '--no-index', '--quiet', '--', relative)
    require(ignored.returncode == 0, 'artifact paths must be gitignored')


def render_payload(package, payload_id, verified_outputs):
    """Render an already validated package using observed verified results only.

    Simultaneous replacement never interprets output values or scans them again.
    Returns exact UTF-8 bytes and their digest; never writes a file or runs code.
    """
    payload = package['payloads'][payload_id]
    path = hashed_file(payload, 'payload ' + payload_id, Path(package['artifact_root']).resolve(),
                       {'content_type', 'slots'})
    require(payload['content_type'].startswith('text/'), 'rendering requires a text payload')
    text = path.read_bytes().decode('utf-8')
    values = {}
    for token, ref in payload['slots'].items():
        result = verified_outputs.get(ref['from_operation'], {})
        require(result.get('status') == 'verified', 'slot requires an observed verified operation result')
        value = result.get('outputs', {}).get(ref['field'])
        require(isinstance(value, (str, int)) and not isinstance(value, bool), 'slot result must be text or id')
        if ref['field'] == 'url':
            url = urlsplit(str(value))
            require(url.scheme == 'https' and url.hostname and not url.username and not url.password,
                    'result URL must be credential-free HTTPS')
            operation = next(op for op in package['operations'] if op['id'] == ref['from_operation'])
            if operation['action'] == 'evidence.upload':
                require(url.hostname.lower() in {h.lower() for h in package['bindings']['attachment_hosts']},
                        'attachment URL outside provider-authorized hosts')
        values[token] = str(value)
    if values:
        pattern = re.compile('|'.join(re.escape(token) for token in sorted(values, key=lambda t: (-len(t), t))))
        text = pattern.sub(lambda match: values[match.group(0)], text)
    data = text.encode('utf-8')
    return data, hashlib.sha256(data).hexdigest()


# Publication contract (docs/process/publication-contract.md): content of any media type, format
# rules and {{media:<id>}} placement markers, each bound to exactly one attached file.
MARKER = re.compile(r'\{\{media:([^{}\s]*)\}\}')
MEDIA_ID = re.compile(r'[a-z0-9][a-z0-9-]*\Z')


def check_publication(package, payloads, root):
    """Validate the optional `publication` section; return the placement plan in content order."""
    pub = obj(package['publication'], {'content_payload', 'media', 'format'}, {'fields', 'labels'}, 'publication')
    content_key = pub['content_payload']
    require(content_key in payloads, 'publication.content_payload names no payload')
    require(payloads[content_key]['content_type'].startswith('text/'), 'publication content must be a text payload')
    text = Path(payloads[content_key]['path']).read_text(encoding='utf-8')
    require(isinstance(pub['media'], list), 'publication.media must be a list')
    media = {}
    for item in pub['media']:
        obj(item, {'id', 'payload'}, {'alt'}, 'publication media')
        require(isinstance(item['id'], str) and MEDIA_ID.fullmatch(item['id']), 'media id must match [a-z0-9][a-z0-9-]*')
        require(item['id'] not in media, 'duplicate_media: ' + item['id'])
        require(item['payload'] in payloads and item['payload'] != content_key, 'media payload missing: ' + item['id'])
        media[item['id']] = item
    plan, seen = [], set()
    for match in MARKER.finditer(text):
        mid = match.group(1)
        require(mid not in seen, 'duplicate_marker: {{media:%s}}' % mid)
        seen.add(mid)
        require(mid in media, 'marker_without_media: {{media:%s}} names no attached file' % mid)
        plan.append({'media': mid, 'payload': media[mid]['payload'], 'offset': match.start()})
    for mid in media:
        require(mid in seen, 'media_without_marker: %s has no {{media:%s}} marker' % (mid, mid))
    fmt = obj(pub['format'], set(), {'template_ref', 'template_payload', 'inline', 'required_sections',
                                     'required_fields', 'allowed_labels'}, 'publication.format')
    require(fmt.get('template_ref') or fmt.get('template_payload') or fmt.get('inline'),
            'publication.format needs a template reference, a template payload or an inline format contract')
    if fmt.get('template_payload') is not None:
        require(fmt['template_payload'] in payloads, 'format template payload missing')
    found = [h.strip().lower() for h in re.findall(r'^#{1,6}\s+(.+?)\s*#*\s*$', text, re.M)]
    position = -1
    for section in fmt.get('required_sections') or []:
        name = str(section).lower()
        require(name in found, 'missing_section: ' + str(section))
        require(found.index(name) >= position, 'section_order: ' + str(section))
        position = found.index(name)
    fields = pub.get('fields') or {}
    for field in fmt.get('required_fields') or []:
        require(fields.get(field) not in (None, ''), 'missing_field: ' + str(field))
    if fmt.get('allowed_labels') is not None:
        for label in pub.get('labels') or []:
            require(label in fmt['allowed_labels'], 'unknown_label: ' + str(label))
    return plan


def place_media(text, references):
    """Replace every {{media:<id>}} marker in place with its rendered reference; never append media.

    `references` maps media id -> the exact reference the target returned for that medium.
    A marker without a reference, or a reference without a marker, is an error.
    """
    used = set()

    def swap(match):
        mid = match.group(1)
        require(mid in references, 'marker_without_media: {{media:%s}}' % mid)
        used.add(mid)
        return references[mid]
    rendered = MARKER.sub(swap, text)
    require(used == set(references), 'media_without_marker: ' + ', '.join(sorted(set(references) - used)))
    return rendered


def hashed_file(ref, label, root=None, extra=()):
    obj(ref, {'path', 'sha256'}, extra, label)
    path = Path(nonempty(ref['path'], label + '.path'))
    require(path.is_absolute(), label + '.path must be absolute')
    path = path.resolve()
    if root is not None:
        require(path.is_relative_to(root), label + ' escapes artifact_root')
    require(isinstance(ref['sha256'], str) and HASH.fullmatch(ref['sha256']), label + ' needs SHA-256')
    require(file_digest(path) == ref['sha256'], label + ' content hash mismatch')
    return path


def validate(path, expected_sha256):
    package = load(path)
    obj(package, {'schema_version', 'package_id', 'package_sha256', 'mode', 'profile',
                  'caller', 'bindings', 'targets', 'artifact_root', 'payloads', 'policy',
                  'lease', 'outputs', 'limits', 'operations', 'draft'}, {'publication'}, label='package')
    require(isinstance(expected_sha256, str) and HASH.fullmatch(expected_sha256),
            'trusted expected SHA-256 must be supplied separately')
    actual = package_digest(package)
    require(actual == expected_sha256 == package['package_sha256'], 'immutable package digest mismatch')
    require(package['schema_version'] == 1, 'unsupported schema version')
    nonempty(package['package_id'], 'package_id')
    mode = package['mode']
    require(mode in {'execute', 'draft'}, 'invalid mode')
    require(package['profile'] == ('publisher' if mode == 'execute' else 'publisher-drafting'),
            'mode/profile mismatch')
    caller = obj(package['caller'], {'role', 'run_id', 'assignment_id', 'authorization_ref',
                                    'readiness_ref', 'permitted_actions'}, optional={'context'}, label='caller')
    for field in caller.keys() - {'permitted_actions'}:
        nonempty(caller[field], 'caller.' + field)
    require(caller.get('context', 'prepared-publication') in {'prepared-publication', 'development-ship'},
            'unsupported Publisher context')
    permitted = set(strings(caller['permitted_actions'], 'permitted_actions'))
    require(permitted <= WRITES.keys(), 'caller permits an unsupported/unsafe operation')

    binding = obj(package['bindings'], {'deployment', 'provider', 'account', 'tracker_repository',
                  'target_repository', 'target_binding', 'actions', 'attachment_hosts'}, label='bindings')
    deployment = load(hashed_file(binding['deployment'], 'deployment'))
    tracker = deployment.get('tracker', {})
    for field in ('provider', 'account'):
        nonempty(binding[field], 'bindings.' + field)
    require(binding['provider'] == tracker.get('provider'), 'deployment provider mismatch')
    if tracker.get('account'):
        require(binding['account'] == tracker['account'], 'deployment account mismatch')
    for field in ('tracker_repository', 'target_repository'):
        repo = nonempty(binding[field], field)
        require(bool(re.fullmatch(r'[^/\s{}]+/[^/\s{}]+', repo)), field + ' must be a resolved owner/repository')
    require(binding['tracker_repository'] == f"{tracker.get('organization')}/{tracker.get('repository')}",
            'tracker repository mismatch')
    if binding['target_binding'] is not None:
        ref = binding['target_binding']
        source = load(hashed_file(ref, 'target_binding', extra={'key'}))
        for part in nonempty(ref.get('key'), 'target_binding.key').split('.'):
            require(isinstance(source, dict) and part in source, 'target binding key missing')
            source = source[part]
        require(source == binding['target_repository'], 'target repository binding mismatch')
    else:
        require(binding['target_repository'] == binding['tracker_repository'],
                'cross-repository target requires a hashed explicit binding')
    bound = set(strings(binding['actions'], 'bindings.actions'))
    require(bound <= READS | WRITES.keys(), 'unknown action binding')
    for action in bound:
        require(deployment.get('provider_actions', {}).get(action), 'unbound action: ' + action)
    require(permitted <= bound, 'permitted action is unbound')
    for host in strings(binding['attachment_hosts'], 'attachment_hosts'):
        require(bool(re.fullmatch(r'[a-zA-Z0-9.-]+', host)), 'attachment_hosts must be hostnames')

    root = Path(nonempty(package['artifact_root'], 'artifact_root'))
    require(root.is_absolute() and root.is_dir(), 'artifact_root must be an existing absolute directory')
    root = root.resolve()
    require_ignored_artifact(root)
    require(Path(path).resolve().is_relative_to(root), 'package escapes artifact_root')
    require_ignored_artifact(path)
    outputs = obj(package['outputs'], {'checkpoint', 'result'}, label='outputs')
    def output_path(value, label):
        candidate = Path(nonempty(value, label))
        require(candidate.is_absolute() and candidate.resolve().is_relative_to(root),
                label + ' escapes artifact_root')
        require(not candidate.is_dir(), label + ' must name a file, not a directory')
        require_ignored_artifact(candidate)
        return candidate.resolve()
    output_paths = [output_path(v, k) for k, v in outputs.items()]
    require(len(set(output_paths)) == len(output_paths), 'output paths collide')
    limits = obj(package['limits'], {'max_retries'}, label='limits')
    require(type(limits['max_retries']) is int and 0 <= limits['max_retries'] <= 3, 'max_retries must be 0..3')
    targets = package['targets']
    require(isinstance(targets, dict), 'targets must be a mapping')
    for key, target in targets.items():
        require(IDENTIFIER.fullmatch(key), 'invalid target key')
        obj(target, {'scope', 'kind', 'repository', 'id', 'selector'}, label='target ' + key)
        require(target['scope'] in {'tracker', 'target'} and
                target['kind'] in {'item', 'change', 'branch', 'repository', 'release'},
                'invalid target scope/kind')
        if target['kind'] != 'repository':
            require(target['scope'] == ('tracker' if target['kind'] == 'item' else 'target'), 'target scope/kind mismatch')
        require(target['repository'] == binding[target['scope'] + '_repository'], 'operation target repository mismatch')
        require(target['id'] is None or isinstance(target['id'], (str, int)), 'invalid target identity')
        obj(target['selector'], set(), {'base', 'head', 'request_id', 'tag'}, 'target selector')
        for value in target['selector'].values():
            nonempty(value, 'selector value')
        require(target['id'] is not None or target['selector'], 'target needs identity or exact selector')

    payloads = package['payloads']
    require(isinstance(payloads, dict), 'payloads must be a mapping')
    input_paths = {Path(path).resolve(), Path(binding['deployment']['path']).resolve()}
    if binding['target_binding']:
        input_paths.add(Path(binding['target_binding']['path']).resolve())
    for key, payload in payloads.items():
        require(IDENTIFIER.fullmatch(key), 'invalid payload key')
        file = hashed_file(payload, 'payload ' + key, root, {'content_type', 'slots'})
        require_ignored_artifact(file)
        input_paths.add(file)
        nonempty(payload.get('content_type'), 'content_type')
        require(isinstance(payload.get('slots'), dict), 'payload slots must be a mapping')
        if payload['slots']:
            require(payload['content_type'].startswith('text/'), 'only text payloads may have slots')
            text = file.read_text()
            for token, ref in payload['slots'].items():
                nonempty(token, 'slot token')
                require(token in text, 'slot token absent from payload')
                obj(ref, {'from_operation', 'field'}, label='slot reference')
            tokens = list(payload['slots'])
            require(not any(a in b for a in tokens for b in tokens if a != b), 'overlapping slot tokens are forbidden')
        require(file not in output_paths, 'output would overwrite an input')
    require(not set(output_paths) & input_paths, 'output would overwrite an input')
    if 'publication' in package:
        check_publication(package, payloads, root)

    policy = obj(package['policy'], {'evidence', 'branch_media', 'allowed_media_paths',
                                     'body_format_ref', 'acceptance_refs'}, label='policy')
    require(policy['evidence'] in {'none', 'attachments'}, 'invalid evidence policy')
    require(policy['branch_media'] in {'forbid', 'allowlisted'}, 'invalid branch media policy')
    strings(policy['allowed_media_paths'], 'allowed_media_paths')
    require(policy['branch_media'] != 'forbid' or not policy['allowed_media_paths'], 'forbidden media cannot be allowlisted')
    nonempty(policy['body_format_ref'], 'body_format_ref')
    strings(policy['acceptance_refs'], 'acceptance_refs', allow_empty=False)
    operations = package['operations']
    require(isinstance(operations, list), 'operations must be a list')

    if mode == 'draft':
        require(not operations and not permitted and not bound, 'draft packages permit no provider operations')
        require(package['lease'] is None, 'draft has no external lease')
        draft = obj(package['draft'], {'template_payload', 'source_payloads', 'output_path',
                                       'acceptance_criteria'}, label='draft')
        require(draft['template_payload'] in payloads, 'draft template payload missing')
        for key in strings(draft['source_payloads'], 'source_payloads', allow_empty=False):
            require(key in payloads, 'draft source payload missing')
        require(not any(p['slots'] for p in payloads.values()), 'draft cannot consume operation result slots')
        draft_path = output_path(draft['output_path'], 'draft output')
        require(draft_path not in input_paths | set(output_paths), 'draft output collides with input/result')
        strings(draft['acceptance_criteria'], 'acceptance_criteria', allow_empty=False)
        return package

    require(package['draft'] is None and operations, 'execute needs operations and no drafting task')
    require('env.check_auth' in bound, 'execution requires env.check_auth binding')
    lease = obj(package['lease'], {'path', 'owner', 'grant_id', 'target_keys', 'expires_at'}, label='lease')
    for field in ('path', 'owner', 'grant_id', 'expires_at'):
        nonempty(lease[field], 'lease.' + field)
    require(Path(lease['path']).is_absolute(), 'lease path must be absolute')
    try:
        expiry = datetime.fromisoformat(lease['expires_at'].replace('Z', '+00:00'))
        require(expiry.tzinfo is not None, 'lease expiry requires a timezone')
    except ValueError as exc:
        raise PackageError('lease expiry must be an ISO timestamp with timezone') from exc
    require(Path(lease['path']).resolve() not in set(output_paths) | input_paths,
            'lease collides with package inputs or outputs')
    leased = set(strings(lease['target_keys'], 'lease.target_keys', allow_empty=False))
    require(leased <= targets.keys(), 'lease references unknown target')
    seen, dedupe_keys, operation_actions = set(), set(), {}

    def reference(value, available, allow_payload=False, tentative=None, tentative_fields=()):
        if isinstance(value, dict):
            if set(value) == {'from_operation', 'field'}:
                require((value['from_operation'] in available and value['field'] in RESULT_FIELDS) or
                        (value['from_operation'] == tentative and value['field'] in tentative_fields),
                        'invalid/forward/undeclared operation output reference')
            elif allow_payload and set(value) == {'rendered_payload_sha256'}:
                require(value['rendered_payload_sha256'] in payloads, 'unknown rendered payload')
                for ref in payloads[value['rendered_payload_sha256']]['slots'].values():
                    reference(ref, available)
            else:
                raise PackageError('executable, unknown or malformed value reference')
        elif isinstance(value, list):
            for item in value:
                reference(item, available, allow_payload)
        else:
            require(value is None or isinstance(value, (str, int, bool)), 'invalid argument/expectation value')

    def target_for(action, key):
        require(key in targets, 'unknown operation target')
        if action not in {'env.check_auth', 'taxonomy.list_labels', 'board.list_items', 'board.list_fields'}:
            require(targets[key]['kind'] == action_kind(action), 'action/target kind mismatch')

    def check_target_id(key, identity, allow_null=False):
        expected = targets[key]['id']
        if expected is not None:
            require(identity == expected or (allow_null and identity is None), 'target id contradicts packaged identity')
        elif identity is not None:
            require(isinstance(identity, dict), 'unresolved target needs declared result identity')

    def reads(items, available, tentative=None, snapshot=False):
        require(isinstance(items, list) and items, 'guards/dedupe/verification reads must be nonempty')
        for read in items:
            obj(read, {'action', 'target', 'target_id', 'arguments', 'expect'}, label='read')
            require(read['action'] in READS and read['action'] in bound, 'unbound or non-read guard action')
            target_for(read['action'], read['target'])
            check_target_id(read['target'], read['target_id'])
            reference(read['target_id'], available, tentative=tentative, tentative_fields={'id'})
            obj(read['arguments'], set(), READ_ARGUMENTS, 'read arguments')
            if 'mode' in read['arguments']:
                require(read['action'] == 'evidence.get' and read['arguments']['mode'] in {'attachment', 'embedded'},
                        'invalid evidence verification mode')
            require(isinstance(read['expect'], dict) and read['expect'], 'read needs exact expectations')
            if read['action'].startswith('change.feedback.'):
                require(read['expect'].get('complete') is True, 'feedback guard/read-back needs complete pagination')
                if snapshot:
                    require(any(isinstance(read['expect'].get(k), str) and HASH.fullmatch(read['expect'][k])
                                for k in ('fingerprint', 'feedback_sha256')), 'feedback guard needs exact snapshot fingerprint')
            for key, value in read['arguments'].items():
                own_fields = {'url'} if key == 'url' else {'id'} if key in {'comment_id', 'thread_id'} else set()
                reference(value, available, tentative=tentative, tentative_fields=own_fields)
            for name, value in read['expect'].items():
                if name == 'fields' and isinstance(value, dict):
                    require(all(isinstance(v, (str, int, bool)) or v is None for v in value.values()),
                            'expected field values must be literal scalars')
                    continue
                reference(value, available, allow_payload=True)

    for operation in operations:
        obj(operation, {'id', 'action', 'target', 'target_id', 'arguments', 'depends_on',
                        'guards', 'dedupe', 'verify'}, label='operation')
        ident, action = operation['id'], operation['action']
        require(isinstance(ident, str) and IDENTIFIER.fullmatch(ident) and ident not in seen, 'duplicate/invalid operation id')
        require(action in WRITES and action in permitted and action in bound, 'unsafe or unbound operation')
        target_for(action, operation['target'])
        require(operation['target'] in leased, 'operation target outside lease')
        dependencies = set(strings(operation['depends_on'], 'depends_on'))
        require(dependencies <= seen, 'dependency is missing, forward or cyclic')
        reference(operation['target_id'], dependencies)
        check_target_id(operation['target'], operation['target_id'], action == 'branch.push')
        require(operation['target_id'] is not None or action in CREATES | {'branch.push'} or
                action_kind(action) == 'repository', 'operation target id unresolved')
        arguments = obj(operation['arguments'], *WRITES[action], label='operation arguments')
        require(arguments, 'operation arguments are empty')
        for key, value in arguments.items():
            if key.endswith('_payload'):
                require(isinstance(value, str) and value in payloads, 'unknown payload reference')
                if key != 'file_payload':
                    require(payloads[value]['content_type'].startswith('text/'), 'body/title payload must be text')
                for ref in payloads[value]['slots'].values():
                    reference(ref, dependencies)
            elif key == 'fields' or (key == 'labels' and action == 'taxonomy.ensure_labels'):
                require(isinstance(value, (dict, list)), key + ' must be structured literal data')
                for inner in (value.values() if isinstance(value, dict) else value):
                    for leaf in (inner.values() if isinstance(inner, dict) else [inner]):
                        require(isinstance(leaf, (str, int, bool)) and not isinstance(leaf, dict),
                                key + ' values must be literal scalars')
            elif key == 'parent_target' or key == 'item_target':
                require(value in targets and targets[value]['kind'] == 'item', key + ' must name a packaged item target')
            else:
                reference(value, dependencies)
                require(value is not None, 'operation argument unresolved')
        if action in {'item.create', 'release.create'}:
            require(operation['target_id'] is None, 'create must use unresolved new target identity')
            require(targets[operation['target']]['selector'], 'create needs an exact selector for its dedupe identity')
        if action == 'item.create':
            nonempty(arguments['type'], 'item type')
            for field in ('labels', 'assignees'):
                if field in arguments:
                    strings(arguments[field], field, allow_empty=False)
            if 'status' in arguments:
                nonempty(arguments['status'], 'entry status')
                nonempty(arguments.get('transition_ref'), 'entry status transition_ref')
        if action in {'item.create', 'item.update'} and 'fields' in arguments:
            require(isinstance(arguments['fields'], dict) and arguments['fields'], 'fields must be a nonempty mapping')
            require('Status' not in arguments['fields'] and 'status' not in arguments['fields'],
                    'status changes only through item.set_status or the create entry status')
            for name, value in arguments['fields'].items():
                nonempty(name, 'field name')
                require(value is not None, 'field value unresolved; a clear must be packaged explicitly')
        if action in {'item.set_status', 'item.close', 'item.reopen'}:
            nonempty(arguments['transition_ref'], 'transition_ref')
        if action == 'item.set_status':
            nonempty(arguments['status'], 'status')
        if action == 'item.close':
            require(arguments['reason'] in CLOSE_REASONS, 'close reason must be completed, not_planned or duplicate')
        if action == 'item.link':
            require(arguments['relation'] in LINK_RELATIONS, 'unknown item relation')
            require(arguments['item_target'] != operation['target'], 'an item cannot link to itself')
        if action == 'board.add_item':
            nonempty(arguments['board'], 'board')
        if action == 'taxonomy.ensure_labels':
            labels = arguments['labels']
            require(isinstance(labels, list) and labels, 'labels must be a nonempty list')
            for label in labels:
                obj(label, {'name'}, {'color', 'description'}, 'label')
                nonempty(label['name'], 'label name')
        if action in {'change.review', 'change.merge'}:
            require(isinstance(arguments['expected_head_sha'], str) and COMMIT.fullmatch(arguments['expected_head_sha']),
                    action + ' needs the exact expected head commit')
        if action == 'change.review':
            require(arguments['event'] in REVIEW_EVENTS, 'unknown review event')
        if action == 'change.merge':
            require(arguments['method'] in MERGE_METHODS, 'unknown merge method')
            nonempty(arguments['approval_ref'], 'approval_ref')
        if action == 'release.create':
            require(isinstance(arguments['tag'], str) and TAG.fullmatch(arguments['tag']), 'release tag must be a version tag')
            require(type(arguments['prerelease']) is bool, 'prerelease flag must be boolean')
            require(targets[operation['target']]['selector'].get('tag') == arguments['tag'], 'release tag selector mismatch')
        if action == 'change.create':
            require(operation['target_id'] is None, 'create must use unresolved new target identity')
            require(type(arguments['draft']) is bool, 'draft flag must be boolean')
            require(all(arguments[k] == targets[operation['target']]['selector'].get(k) for k in ('base', 'head')),
                    'create branch selector mismatch')
        if action == 'branch.push':
            require(isinstance(arguments['commit'], str) and COMMIT.fullmatch(arguments['commit']), 'push needs existing full commit id')
            require(arguments['branch'] == targets[operation['target']]['id'], 'push branch identity mismatch')
        if action == 'change.ready_for_review':
            require(isinstance(arguments['expected_head_sha'], str) and COMMIT.fullmatch(arguments['expected_head_sha']),
                    'ready for review needs the exact expected head commit')
        if action == 'change.link_item':
            key = arguments['item_target']
            require(key in targets and targets[key]['kind'] == 'item', 'link item target mismatch')
        if action in {'item.tag', 'item.assign'}:
            for value in arguments.values():
                strings(value, 'metadata values', allow_empty=False)
        if action in {'change.tag_add', 'change.tag_remove'}:
            nonempty(arguments['label'], 'metadata label')
        reads(operation['guards'], dependencies, snapshot=True)
        require(any(r['action'] == 'env.check_auth' and r['expect'].get('account') == binding['account']
                    for r in operation['guards']), 'mutation requires an observed exact-account guard')
        dedupe = obj(operation['dedupe'], {'key', 'reads'}, label='dedupe')
        key = nonempty(dedupe['key'], 'dedupe.key')
        require(key not in dedupe_keys, 'duplicate dedupe key')
        dedupe_keys.add(key)
        reads(dedupe['reads'], dependencies)
        reads(operation['verify'], dependencies, tentative=ident)
        target = operation['target']
        required_read = ('branch.list' if action == 'branch.push' else 'item.list' if action == 'item.create' else
                         'item.get' if action_kind(action) == 'item' and not action.startswith('comment.') else
                         'comment.list' if action.startswith('comment.') else
                         'taxonomy.list_labels' if action == 'taxonomy.ensure_labels' else
                         'release.list' if action == 'release.create' else
                         'change.list' if action == 'change.create' else 'change.get')
        require(any(r['action'] == required_read and r['target'] == target for r in operation['guards']),
                'mutation lacks an action-specific guard on its own target')
        if action == 'change.update':
            require(any(r['action'] == 'change.get' and r['target'] == target and
                        {'head_sha', 'body_sha256'} <= r['expect'].keys() for r in operation['guards']),
                    'change update requires expected remote head and body fingerprints')
        dedupe_read = ('change.feedback.comments' if action.startswith('change.comment') else
                      'comment.list' if action.startswith('comment.') else required_read)
        require(any(r['action'] == dedupe_read and r['target'] == target for r in dedupe['reads']),
                'dedupe lacks an action-specific read on its own target')
        verify_read = ('change.get' if action == 'change.create' else
                       'item.get' if action == 'item.create' else
                       'release.get' if action == 'release.create' else
                       'change.feedback.reviews' if action == 'change.review' else
                       'change.feedback.comments' if action.startswith('change.comment') else
                       'evidence.get' if action == 'evidence.upload' else required_read)
        own_verifications = [r for r in operation['verify'] if r['action'] == verify_read and r['target'] == target]
        require(own_verifications, 'mutation lacks action-specific verification on its own target')
        if action in {'change.create', 'change.update', 'change.comment', 'change.comment_update', 'comment.add',
                      'comment.update', 'item.create', 'item.update', 'release.create', 'change.review'}:
            for arg in ('body_payload', 'title_payload'):
                if arg in arguments:
                    expected = { 'rendered_payload_sha256': arguments[arg] }
                    field = 'body_sha256' if arg == 'body_payload' else 'title_sha256'
                    require(any(r['expect'].get(field) == expected for r in own_verifications),
                            'verification must match exact rendered ' + arg)
        if action == 'change.ready_for_review':
            head = arguments['expected_head_sha']
            require(any(r['action'] == 'change.get' and r['target'] == target and r['expect'].get('state') == 'open'
                        and r['expect'].get('merged') is False and r['expect'].get('head_sha') == head
                        for r in operation['guards']),
                    'ready for review requires an open, unmerged guard at the expected head')
            require(any(r['expect'].get('is_draft') is False and r['expect'].get('state') == 'open'
                        and r['expect'].get('head_sha') == head for r in own_verifications),
                    'ready for review verification must show not a draft at the expected head')
        if action in {'item.update', 'item.set_status', 'item.close', 'item.reopen'}:
            require(any(r['action'] == 'item.get' and r['target'] == target and
                        ({'body_sha256'} if 'body_payload' in arguments else set()) |
                        ({'status'} if action == 'item.set_status' else set()) |
                        ({'state'} if action in {'item.close', 'item.reopen'} else set()) <= r['expect'].keys()
                        for r in operation['guards']), action + ' requires the expected current item state as a guard')
        gaps = live_text_gaps(action, arguments, target, operation['guards'])
        require(not gaps, 'live_text_guard_missing: ' + action + ' requires a live-text guard on its own target expecting ' + ', '.join(gaps))
        if action == 'item.set_status':
            require(any(r['expect'].get('status') == arguments['status'] for r in own_verifications),
                    'status verification must show the requested status')
        if action in {'item.close', 'item.reopen'}:
            state = 'closed' if action == 'item.close' else 'open'
            require(any(r['expect'].get('state') == state for r in own_verifications),
                    action + ' verification must show the item ' + state)
        if action in {'item.create', 'item.update'} and 'fields' in arguments:
            require(any(r['expect'].get('fields') == arguments['fields'] for r in own_verifications),
                    'field verification must show the exact requested values')
        if action == 'item.create' and 'status' in arguments:
            require(any(r['expect'].get('status') == arguments['status'] for r in own_verifications),
                    'create verification must show the frozen entry status')
        if action == 'item.link':
            require(any(isinstance(r['expect'].get('links'), list) for r in own_verifications),
                    'link verification needs the exact resulting links')
        if action == 'board.add_item':
            require(any(isinstance(r['expect'].get('boards'), list) and arguments['board'] in r['expect']['boards']
                        for r in own_verifications), 'board verification must show the item on the board')
        if action == 'taxonomy.ensure_labels':
            names = {label['name'] for label in arguments['labels']}
            require(any(isinstance(r['expect'].get('labels'), list) and names <= set(r['expect']['labels'])
                        for r in own_verifications), 'label verification must show every ensured label')
        if action in {'change.review', 'change.merge'}:
            head = arguments['expected_head_sha']
            require(any(r['action'] == 'change.get' and r['target'] == target and r['expect'].get('state') == 'open'
                        and r['expect'].get('merged') is False and r['expect'].get('head_sha') == head
                        for r in operation['guards']), action + ' requires an open, unmerged guard at the expected head')
        if action == 'change.merge':
            require(any(r['expect'].get('merged') is True and r['expect'].get('merge_head_sha') == head
                        for r in own_verifications), 'merge verification must show the change merged at the expected head')
        if action == 'release.create':
            require(any(r['expect'].get('tag') == arguments['tag'] and r['expect'].get('prerelease') == arguments['prerelease']
                        for r in own_verifications), 'release verification must show the exact tag and prerelease flag')
        if action == 'branch.push':
            require(any(r['expect'].get('head_sha') == arguments['commit'] for r in own_verifications),
                    'push verification must match exact commit')
        if action in {'change.tag_add', 'change.tag_remove', 'item.tag', 'item.assign'}:
            field = 'assignees' if action == 'item.assign' else 'labels'
            expected_lists = [r['expect'].get(field) for r in own_verifications]
            require(any(isinstance(values, list) for values in expected_lists), 'metadata verification needs exact resulting ' + field)
            if action in {'change.tag_add', 'change.tag_remove'}:
                require(any(isinstance(values, list) and (arguments['label'] in values) == (action == 'change.tag_add')
                            for values in expected_lists), 'metadata verification contradicts requested label change')
            if action == 'item.tag':
                require(any(isinstance(values, list) and set(arguments.get('add', [])) <= set(values)
                            and not set(arguments.get('remove', [])) & set(values) for values in expected_lists),
                        'metadata verification contradicts requested item labels')
            if action == 'item.assign':
                require(arguments['assignees'] in expected_lists, 'metadata verification contradicts requested assignees')
        if action == 'evidence.upload':
            require(policy['evidence'] == 'attachments' and binding['attachment_hosts'], 'upload requires declared attachment policy/hosts')
            require(any(r['expect'].get('loaded') is True and r['arguments'].get('url') ==
                        {'from_operation': ident, 'field': 'url'} and r['arguments'].get('mode') == 'attachment'
                        for r in own_verifications), 'upload requires attachment-mode evidence.get for its own returned URL')
        if action in {'change.create', 'change.update'} and 'body_payload' in arguments:
            for ref in payloads[arguments['body_payload']]['slots'].values():
                if ref['field'] == 'url' and operation_actions.get(ref['from_operation']) == 'evidence.upload':
                    require(any(r['action'] == 'evidence.get' and r['target'] == target and
                                r['arguments'].get('url') == ref and r['arguments'].get('mode', 'embedded') == 'embedded'
                                and r['expect'].get('loaded') is True for r in operation['verify']),
                            'description must verify its uploaded attachment in embedded mode')
        seen.add(ident)
        operation_actions[ident] = action
    require(permitted == {op['action'] for op in operations}, 'permitted actions must exactly match packaged operations')
    return package


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('package', type=Path)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--expected-sha256')
    group.add_argument('--print-hash', action='store_true', help='Compute only; does not validate/authorize execution')
    args = parser.parse_args()
    try:
        if args.print_hash:
            print(package_digest(load(args.package)))
        else:
            result = validate(args.package, args.expected_sha256)
            print(f"Valid {result['mode']} publication package {result['package_id']} (offline only)")
    except (PackageError, TypeError, KeyError, AttributeError) as exc:
        print(f'Invalid publication package: {exc}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
