"""Maintain the compatibility schema export from the canonical registry."""
import json,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
registry=json.loads((root/'tool-registry.json').read_text())
names=[x['name'] for x in registry['tools']]
assert len(names)==len(set(names)), 'Duplicate tool names'
target=root/'browser-tool-schema.json'
if '--check' in sys.argv:
    assert json.loads(target.read_text())==registry['tools'], 'Compatibility schema diverged from registry'
else:target.write_text(json.dumps(registry['tools'],indent=2)+'\n')
print('Canonical registry and compatibility schema agree.')
