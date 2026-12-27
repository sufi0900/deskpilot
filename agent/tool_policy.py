"""Provider adapters share one versioned capability registry."""
import copy, json
from pathlib import Path

REGISTRY = json.loads((Path(__file__).resolve().parents[1] / 'tool-registry.json').read_text())
OPERATIONS = tuple(x['name'] for x in REGISTRY['operations'])
STANDING_ORDERS=json.loads((Path(__file__).resolve().parents[1]/'standing-orders.json').read_text())
STANDING_POLICY='Standing orders v'+str(STANDING_ORDERS['version'])+':\n'+'\n'.join(STANDING_ORDERS['rules'])
POLICY = STANDING_POLICY+'\n'+REGISTRY['policy']
DEFINITIONS = REGISTRY['tools']
TOOL_NAMES = ('workspace_state', 'propose_plan', 'approve_plan', *(x['name'] for x in DEFINITIONS))

def plan_schema():
    from .contracts import Plan
    schema = copy.deepcopy(Plan.model_json_schema())
    schema['$defs']['Step']['properties']['tool']['enum'] = [x['name'] for x in REGISTRY['operations'] if x['exposed']]
    return schema

def validate_tool(name, args):
    if name not in TOOL_NAMES:
        raise ValueError('UNKNOWN_TOOL: Use a tool from the canonical registry; no action executed.')
    if not isinstance(args, dict):
        raise ValueError('INVALID_ARGUMENTS: Tool arguments must be an object.')
    definition = next((d for d in DEFINITIONS if d['name'] == name), None)
    if not definition: return
    schema = definition['parameters']; props = schema.get('properties', {})
    if set(schema.get('required', [])) - set(args):
        raise ValueError('INVALID_ARGUMENTS: Missing required fields: ' + ', '.join(sorted(set(schema['required']) - set(args))))
    if schema.get('additionalProperties') is False and set(args) - set(props):
        raise ValueError('INVALID_ARGUMENTS: Unknown argument fields; consult the supplied schema.')
    def check(value, spec):
        kind = spec.get('type')
        valid = {'string': lambda: isinstance(value,str), 'integer': lambda: type(value) is int,
                 'boolean': lambda: type(value) is bool, 'array': lambda: isinstance(value,list),
                 'object': lambda: isinstance(value,dict), 'number': lambda: type(value) in (int,float)}
        if kind in valid and not valid[kind](): return False
        if 'enum' in spec and value not in spec['enum']: return False
        if kind == 'array': return all(check(v,spec.get('items',{})) for v in value)
        if kind == 'object':
            p=spec.get('properties',{})
            if set(spec.get('required',[]))-set(value): return False
            if spec.get('additionalProperties') is False and set(value)-set(p): return False
            return all(check(v,p[k]) for k,v in value.items() if k in p)
        return True
    for key,value in args.items():
        if key in props and not check(value,props[key]):
            raise ValueError('INVALID_ARGUMENTS: Invalid field ' + key + '; values are omitted from diagnostics.')
