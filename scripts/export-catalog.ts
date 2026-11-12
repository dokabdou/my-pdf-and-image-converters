/**
 * Exports the Python backend's copy of the tool catalog.
 * shared/catalog.ts stays the source of truth for the UI; this JSON keeps the
 * server validation/defaults in sync without duplicating 40 tool definitions.
 *
 *   npm run catalog:json
 */
import fs from "node:fs";
import path from "node:path";
import { TOOLS } from "../shared/catalog.js";

const tools = TOOLS.map((tool) => ({
  id: tool.id,
  category: tool.category,
  accept: tool.accept,
  multiple: tool.multiple,
  minFiles: tool.minFiles,
  maxFiles: tool.maxFiles ?? null,
  requires: tool.requires ?? null,
  options: (tool.options ?? []).map((option) => ({
    id: option.id,
    kind: option.kind,
    default: option.default,
    visibleIf: option.visibleIf ?? null,
    label: option.label,
  })),
}));

const target = path.resolve("shared/catalog.json");
fs.writeFileSync(target, JSON.stringify({ version: 1, tools }, null, 2) + "\n");
console.log(`wrote ${tools.length} tools to ${target}`);
