from typing import Literal
from .tool_policy import OPERATIONS
import pydantic
from pydantic import BaseModel, Field

_V2 = int(getattr(pydantic, '__version__', '2').split('.')[0]) >= 2
if _V2:
    from pydantic import ConfigDict
    class Step(BaseModel):
        model_config=ConfigDict(extra='forbid')
        tool:Literal[OPERATIONS]
        target:str=Field(default='',max_length=1000)
        text:str=Field(default='',max_length=120000)
    class Plan(BaseModel):
        model_config=ConfigDict(extra='forbid')
        summary:str=Field(max_length=2000)
        steps:list[Step]=Field(min_length=0,max_length=8)
    class Prompt(BaseModel):
        model_config=ConfigDict(extra='forbid')
        text:str=Field(min_length=1,max_length=6000)
        model:str=Field(default='qwen3:8b',min_length=1,max_length=120)
    class Config(BaseModel):
        model_config=ConfigDict(extra='forbid')
        model:str=Field(min_length=1,max_length=120)
else:
    class _Base(BaseModel):
        class Config:
            extra = 'forbid'
        def model_dump(self):
            return self.dict()
        @classmethod
        def model_validate(cls, obj):
            return cls.parse_obj(obj)
        @classmethod
        def model_validate_json(cls, raw):
            return cls.parse_raw(raw)
    class Step(_Base):
        tool:Literal[OPERATIONS]
        target:str=Field(default='',max_length=1000)
        text:str=Field(default='',max_length=120000)
    class Plan(_Base):
        summary:str=Field(max_length=2000)
        steps:list[Step]=Field(min_items=0,max_items=8)
    class Prompt(_Base):
        text:str=Field(min_length=1,max_length=6000)
        model:str=Field(default='qwen3:8b',min_length=1,max_length=120)
    class Config(_Base):
        model:str=Field(min_length=1,max_length=120)
