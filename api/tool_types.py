from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable


@dataclass
class ToolOutput:
    path: str
    name: str


@dataclass
class ToolResult:
    outputs: list[ToolOutput]
    zip_name: str | None = None
    summary: str | None = None
    meta: dict[str, Any] | None = None


@dataclass
class ToolContext:
    files: list[Any]
    extras: dict[str, Any]
    options: dict[str, Any]
    work_dir: str
    progress: Callable[[float, str | None], None] = lambda value, stage=None: None
    caps: dict[str, Any] = field(default_factory=dict)
    log: Callable[..., None] = lambda *args, **kwargs: None


ToolHandler = Callable[[ToolContext], ToolResult]
