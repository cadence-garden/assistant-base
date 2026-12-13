#!/usr/bin/env python3
"""Resolve a consumer project from confirmed bindings. No network or writes."""
import argparse
import copy
import json
import re
import sys
from urllib.parse import urlsplit
from pathlib import Path, PurePosixPath
import yaml

ID = re.compile(r'[a-z0-9][a-z0-9_-]*\Z')


def resource(url):
    if not isinstance(url, str):
        raise ValueError('resource URL must be a string')
    u = urlsplit(url)
    if u.scheme != 'https' or u.hostname != 'github.com' or u.username or u.password or u.port:
        raise ValueError('unsupported resource; inspect its provider explicitly')
    parts = u.path.strip('/').split('/')
    if any(not re.fullmatch(r'[A-Za-z0-9_.-]+', s) or s in ('.', '..') for s in parts):
        raise ValueError('unsupported resource path')
    if len(parts) >= 4 and parts[0] in ('orgs', 'users') and parts[2] == 'projects' and parts[3].isdigit():
        if len(parts) != 4 and not (len(parts) == 6 and parts[4] == 'views' and parts[5].isdigit()):
            raise ValueError('unsupported board path')
        return 'board', 'https://github.com/' + '/'.join(parts[:4]).lower()
    if len(parts) == 2 or (len(parts) == 4 and parts[2] in ('issues', 'pull') and parts[3].isdigit()):
        repo = parts[1].removesuffix('.git')
        if not repo:
            raise ValueError('empty repository')
        kind = {'issues': 'issue', 'pull': 'pull'}.get(parts[2], 'repository') if len(parts) == 4 else 'repository'
        return kind, 'https://github.com/' + parts[0].lower() + '/' + repo.lower()
    raise ValueError('unsupported resource path')


def validate(registry, seed_root=None):
    if not isinstance(registry, dict) or registry.get('schema_version') != 1:
        raise ValueError('unsupported project registry')
    projects = registry.get('projects')
    if not isinstance(projects, dict):
        raise ValueError('projects must be a mapping')
    owned_paths = []
    for pid, p in projects.items():
        if not isinstance(pid, str) or not ID.fullmatch(pid) or not isinstance(p, dict):
            raise ValueError('invalid project entry')
        for group in ('backlogs', 'repositories'):
            entries = p.get(group, {})
            if not isinstance(entries, dict):
                raise ValueError('invalid ' + group)
            for key, value in entries.items():
                if not isinstance(key, str) or not ID.fullmatch(key) or not isinstance(value, dict):
                    raise ValueError('invalid resource entry')
        if p.get('state', 'draft') not in ('draft', 'configured'):
            raise ValueError('invalid project state')
        roles = p.get('enabled_roles', [])
        if not isinstance(roles, list) or any(not isinstance(x, str) or not ID.fullmatch(x) for x in roles) or len(set(roles)) != len(roles):
            raise ValueError('enabled_roles must contain unique role IDs')
        for b in p.get('backlogs', {}).values():
            deployment = b.get('deployment')
            if deployment is not None and (not isinstance(deployment, str) or not ID.fullmatch(deployment)):
                raise ValueError('deployment must be a local ID')
            for field, expected in (('repository_url', 'repository'), ('board_url', 'board')):
                if b.get(field) is not None and resource(b[field])[0] != expected:
                    raise ValueError('stored ' + field + ' has wrong resource kind')
        for repo in p.get('repositories', {}).values():
            if repo.get('url') is not None and resource(repo['url'])[0] != 'repository':
                raise ValueError('stored repository URL has wrong resource kind')
        routes = p.get('routes', [])
        if not isinstance(routes, list):
            raise ValueError('routes must be a list')
        for route in routes:
            if not isinstance(route, dict) or not isinstance(route.get('backlog'), str) or not isinstance(route.get('repository'), str) or route.get('backlog') not in p.get('backlogs', {}) or route.get('repository') not in p.get('repositories', {}) or not isinstance(route.get('flow'), str) or not route['flow'].strip():
                raise ValueError('route needs existing backlog, repository and flow')
        for field in ('context', 'config_root'):
            value = p.get(field)
            if value is None:
                continue  # Missing fields remain draft, never readiness evidence.
            if not isinstance(value, str) or not value.strip() or '\\' in value or '\x00' in value:
                raise ValueError('project paths must stay within consumer')
            path = PurePosixPath(value)
            if path.is_absolute() or '..' in path.parts or str(path) == '.':
                raise ValueError('project paths must stay within consumer')
            normalized = Path(str(path))
            if seed_root is not None:
                root = Path(seed_root).resolve()
                normalized = (root / normalized).resolve()
                if not normalized.is_relative_to(root) or normalized == root:
                    raise ValueError('project path escapes consumer through symlink')
            for owner, other in owned_paths:
                if owner != pid and (normalized == other or normalized.is_relative_to(other) or other.is_relative_to(normalized)):
                    raise ValueError('project context/config roots overlap')
            owned_paths.append((pid, normalized))
        default = p.get('default_backlog')
        if default is not None and (not isinstance(default, str) or default not in p.get('backlogs', {})):
            raise ValueError('unknown default backlog')
    if registry.get('default_project') is not None and (not isinstance(registry['default_project'], str) or registry['default_project'] not in projects):
        raise ValueError('unknown default project')
    return projects


def resolve(registry, project=None, backlog=None, url=None, flow=None, repository=None, require_backlog=False, seed_root=None):
    projects = validate(registry, seed_root)
    if project is not None and project not in projects:
        raise ValueError('unknown project')
    if backlog is not None and project is None:
        raise ValueError('explicit backlog requires explicit project')
    if backlog is not None and backlog not in projects[project].get('backlogs', {}):
        raise ValueError('unknown backlog')
    matches = []; repo_matches = []; kind = canonical = None
    if url:
        kind, canonical = resource(url)
        for pid, p in projects.items():
            for bid, b in p.get('backlogs', {}).items():
                field = 'board_url' if kind == 'board' else 'repository_url'
                if kind != 'pull' and b.get(field) and resource(b[field])[1] == canonical:
                    matches.append((pid, bid))
            for rid, repo in p.get('repositories', {}).items():
                if kind != 'board' and repo.get('url') and resource(repo['url'])[1] == canonical:
                    repo_matches.append((pid, rid))
        candidates = sorted({p for p, _ in matches + repo_matches})
        if project and candidates and project not in candidates:
            return {'status': 'clarify', 'reason': 'resource conflicts with explicit project', 'candidates': candidates}
        if project:
            matches = [m for m in matches if m[0] == project]
            repo_matches = [m for m in repo_matches if m[0] == project]
        elif len(candidates) > 1:
            return {'status': 'clarify', 'reason': 'resource matches several projects', 'candidates': candidates}
        elif candidates:
            project = candidates[0]
        if backlog is not None and matches and (project, backlog) not in matches:
            return {'status': 'clarify', 'reason': 'resource conflicts with explicit backlog'}
        if len(matches) > 1 and backlog is None:
            return {'status': 'clarify', 'reason': 'resource matches several backlogs', 'candidates': [b for _, b in matches]}
        if matches:
            project, backlog = (project, backlog) if backlog else matches[0]
        elif kind in ('issue', 'board') or not repo_matches:
            return {'status': 'propose', 'project': project or registry.get('default_project'),
                    'resource_kind': kind, 'url': canonical,
                    'reason': 'new relationship needs confirmation; no config changed',
                    'candidates': candidates or sorted(projects)}
    project = project or registry.get('default_project')
    if project is None:
        return {'status': 'clarify', 'reason': 'select a project', 'candidates': sorted(projects)}
    p = projects[project]
    backlog = backlog or p.get('default_backlog')
    if require_backlog and backlog is None:
        return {'status': 'clarify', 'reason': 'select a backlog', 'project': project}
    repos = p.get('repositories', {})
    if repository is not None and repository not in repos:
        raise ValueError('unknown implementation repository')
    route_source = 'explicit' if repository else None
    if repository is None and flow and backlog:
        routes = [x.get('repository') for x in p.get('routes', []) if x.get('flow') == flow and x.get('backlog') == backlog]
        if len(set(routes)) > 1:
            return {'status': 'clarify', 'reason': 'conflicting configured routes', 'project': project}
        if routes:
            repository = routes[0]; route_source = 'confirmed route'
    if repository is not None and repository not in repos:
        raise ValueError('route references unknown repository')
    if kind in ('repository', 'pull') and repo_matches:
        linked = {rid for pid, rid in repo_matches if pid == project}
        if repository is not None and repository not in linked:
            return {'status': 'clarify', 'reason': 'linked repository conflicts with selected repository', 'project': project}
        if repository is None:
            if len(linked) > 1:
                return {'status': 'clarify', 'reason': 'resource matches several repositories', 'project': project, 'candidates': sorted(linked)}
            repository = next(iter(linked)); route_source = 'resource'

    return {'status': 'selected', 'project': project, 'backlog': backlog,
            'repository': repository, 'route_source': route_source,
            'repository_binding': {key: copy.deepcopy(repos[repository].get(key))
                                   for key in ('url', 'checkout', 'base_branch', 'verification_profile')} if repository else None,
            'deployment': p.get('backlogs', {}).get(backlog, {}).get('deployment'),
            'context': p.get('context'), 'config_root': p.get('config_root'),
            'enabled_roles': copy.deepcopy(p.get('enabled_roles', [])),
            'project_state': p.get('state', 'draft'),
            'repository_matches': [rid for pid, rid in repo_matches if pid == project],
            'readiness': 'not verified; required backlog, role, account and action bindings must be checked'}


def confirmed_binding(registry, project, group, key, field, url):
    """Return a copy for an explicitly confirmed additive binding; caller persists."""
    projects = validate(registry)
    if project not in projects or not isinstance(key, str) or not ID.fullmatch(key):
        raise ValueError('unknown project or invalid resource key')
    allowed = {'backlogs': {'repository_url', 'board_url'}, 'repositories': {'url'}}
    if group not in allowed or field not in allowed[group]:
        raise ValueError('unsupported binding field')
    kind, canonical = resource(url)
    if (field == 'board_url') != (kind == 'board') or (group == 'backlogs' and kind == 'pull'):
        raise ValueError('resource kind does not prove this binding')
    new = copy.deepcopy(registry)
    entry = new['projects'][project].setdefault(group, {}).setdefault(key, {})
    if entry.get(field) and resource(entry[field])[1] != canonical:
        raise ValueError('existing binding conflicts; explicit reconciliation required')
    entry[field] = canonical
    return new


def confirmed_route(registry, project, backlog, flow, repository):
    """Add a user-confirmed route without changing defaults or replacing conflicts."""
    projects = validate(registry)
    if project not in projects or backlog not in projects[project].get('backlogs', {}) or repository not in projects[project].get('repositories', {}) or not isinstance(flow, str) or not flow.strip():
        raise ValueError('route must reference existing project resources and a flow')
    new = copy.deepcopy(registry)
    routes = new['projects'][project].setdefault('routes', [])
    route = {'backlog': backlog, 'flow': flow, 'repository': repository}
    existing = [r for r in routes if r['backlog'] == backlog and r['flow'] == flow]
    if existing and any(r['repository'] != repository for r in existing):
        raise ValueError('route conflicts; explicit reconciliation required')
    if not existing:
        routes.append(route)
    return new


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('registry')
    cli.add_argument('--project'); cli.add_argument('--backlog'); cli.add_argument('--url')
    cli.add_argument('--flow'); cli.add_argument('--repository')
    cli.add_argument('--require-backlog', action='store_true')
    a = cli.parse_args()
    try:
        with open(a.registry, encoding='utf-8') as f:
            registry = yaml.safe_load(f)
        print(json.dumps(resolve(registry, a.project, a.backlog, a.url, a.flow, a.repository, a.require_backlog, Path(a.registry).absolute().parent.parent), indent=2))
    except (ValueError, OSError, yaml.YAMLError) as e:
        print(str(e), file=sys.stderr); sys.exit(1)
