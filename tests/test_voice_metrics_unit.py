"""Validate the actual Metrics class without starting Windows/FastAPI services."""
import ast,json,subprocess,sys
from pathlib import Path
from pydantic import BaseModel,ConfigDict,Field,ValidationError
ROOT=Path(__file__).resolve().parents[1]
tree=ast.parse((ROOT/'agent/server.py').read_text())
node=next(n for n in tree.body if isinstance(n,ast.ClassDef) and n.name=='Metrics')
namespace={'BaseModel':BaseModel,'ConfigDict':ConfigDict,'Field':Field}
exec(compile(ast.Module(body=[node],type_ignores=[]),'Metrics','exec'),namespace)
Metrics=namespace['Metrics']
for payload in [{'transcription':2.4,'thinking':10.4,'speech':19.0},{'transcription':.2,'thinking':.4,'speech':1.1,'voiceStart':.1,'toAudio':.7}]:
    assert Metrics.model_validate(payload).speech==payload['speech']
for extra in [{'speech':float('nan')},{'speech':-1},{'speech':3601},{'unknown':1}]:
    try:
        Metrics.model_validate({'transcription':1,'thinking':2,**extra})
    except ValidationError:
        pass
    else:
        raise AssertionError('Invalid timing accepted')
print('Actual Metrics schema accepts speech duration and retains finite/range/unknown-field rejection.')
