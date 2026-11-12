from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .config import ROOT


@dataclass(frozen=True)
class OptionSpec:
    id: str
    kind: str
    default: Any
    label: dict[str, str] = field(default_factory=dict)
    visible_if: dict[str, Any] | None = None


@dataclass(frozen=True)
class ToolSpec:
    id: str
    category: str
    accept: tuple[str, ...]
    multiple: bool
    min_files: int
    max_files: int | None
    requires: str | None
    options: tuple[OptionSpec, ...]


def _load() -> tuple[ToolSpec, ...]:
    path = Path(ROOT) / "shared" / "catalog.json"
    if not path.exists():
        raise RuntimeError(
            f"{path} is missing. Run `npm run catalog:json` (or build the image) to export the tool catalog."
        )
    payload = json.loads(path.read_text(encoding="utf-8"))
    tools: list[ToolSpec] = []
    for item in payload["tools"]:
        tools.append(
            ToolSpec(
                id=item["id"],
                category=item["category"],
                accept=tuple(item["accept"]),
                multiple=bool(item["multiple"]),
                min_files=int(item["minFiles"]),
                max_files=item["maxFiles"],
                requires=item.get("requires"),
                options=tuple(
                    OptionSpec(
                        id=option["id"],
                        kind=option["kind"],
                        default=option.get("default"),
                        label=option.get("label") or {},
                        visible_if=option.get("visibleIf"),
                    )
                    for option in item.get("options", [])
                ),
            )
        )
    return tuple(tools)


TOOLS = _load()
TOOL_BY_ID = {tool.id: tool for tool in TOOLS}


def default_options(tool: ToolSpec) -> dict[str, Any]:
    return {option.id: option.default for option in tool.options}


def visible_option_ids(tool: ToolSpec, values: dict[str, Any]) -> set[str]:
    visible: set[str] = set()
    for option in tool.options:
        if option.visible_if:
            allowed = {str(value) for value in option.visible_if.get("in", [])}
            if str(values.get(option.visible_if.get("id"), "")) not in allowed:
                continue
        visible.add(option.id)
    return visible


def label(tool: ToolSpec, locale: str = "fr") -> str:
    return tool.id
