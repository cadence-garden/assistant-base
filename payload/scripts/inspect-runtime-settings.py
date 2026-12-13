#!/usr/bin/env python3
"""Read model/effort candidates only; never infer runtime selection or availability."""
import argparse
import json
import os
from pathlib import Path
import re
import tomllib

MODEL = re.compile(r'[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}\Z')
EFFORTS = {'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'auto'}


def values(data, runtime):
    result = {}
    for source, key in [('model', 'model'), ('model_reasoning_effort' if runtime == 'codex' else 'effortLevel', 'effort')]:
        value = data.get(source)
        if value is None:
            continue
        if not isinstance(value, str) or (key == 'model' and (not MODEL.fullmatch(value) or value.startswith('sk-'))) or (key == 'effort' and value not in EFFORTS):
            result[key] = {'status': 'invalid; inspect configuration locally'}
        else:
            result[key] = {'status': 'observed', 'value': value}
    return result


def inspect(consumer, codex_home, claude_home):
    consumer = Path(consumer).resolve()
    inputs = [('codex', 'user', Path(codex_home) / 'config.toml'),
              ('codex', 'project', consumer / '.codex/config.toml'),
              ('claude', 'user', Path(claude_home) / 'settings.json'),
              ('claude', 'project', consumer / '.claude/settings.json'),
              ('claude', 'project-local', consumer / '.claude/settings.local.json')]
    observations = []
    for runtime, scope, path in inputs:
        row = {'runtime': runtime, 'scope': scope, 'source': str(path)}
        try:
            raw = path.read_text(encoding='utf-8')
            data = tomllib.loads(raw) if runtime == 'codex' else json.loads(raw)
            if not isinstance(data, dict):
                raise ValueError('mapping required')
            row.update(status='read', settings=values(data, runtime))
            if runtime == 'codex' and isinstance(data.get('profiles'), dict):
                selected = data.get('profile')
                profile = data['profiles'].get(selected) if isinstance(selected, str) else None
                if isinstance(profile, dict):
                    row['configured_profile_settings'] = values(profile, runtime)
        except FileNotFoundError:
            row['status'] = 'absent'
        except OSError:
            row['status'] = 'unavailable'
        except (ValueError, UnicodeError):
            row['status'] = 'invalid configuration; contents omitted'
        observations.append(row)
    return {'observations': observations, 'selection': 'not inferred',
            'availability': 'not verified',
            'limits': 'Candidate settings only. Runtime policy, trust, CLI/session overrides, other config layers and model support require separate checks. No files changed.'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--consumer', required=True, type=Path)
    parser.add_argument('--codex-home', type=Path, default=Path(os.environ.get('CODEX_HOME', str(Path.home() / '.codex'))))
    parser.add_argument('--claude-home', type=Path, default=Path.home() / '.claude')
    args = parser.parse_args()
    print(json.dumps(inspect(args.consumer, args.codex_home, args.claude_home), indent=2))
