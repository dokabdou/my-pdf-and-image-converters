from __future__ import annotations

from .errors import bad_request


def parse_ranges(value: str | None, total: int, *, unique: bool = False, empty_means_all: bool = True) -> list[int]:
    """Parse a human page-range expression into 0-based indexes."""
    if total <= 0:
        return []
    raw = (value or "").strip().lower()
    if not raw:
        return list(range(total)) if empty_means_all else []

    tokens = [token for token in raw.replace(";", " ").replace(",", " ").split() if token]
    pages: list[int] = []

    def clamp(page: int) -> int:
        return max(1, min(total, page))

    for token in tokens:
        if token in {"all", "tous", "toutes", "*"}:
            pages.extend(range(1, total + 1))
            continue
        if token in {"odd", "impair", "impairs", "impaires"}:
            pages.extend(range(1, total + 1, 2))
            continue
        if token in {"even", "pair", "pairs"}:
            pages.extend(range(2, total + 1, 2))
            continue
        if token.isdigit():
            pages.append(clamp(int(token)))
            continue
        if "-" in token or "–" in token:
            left, _, right = token.replace("–", "-").partition("-")
            try:
                start = clamp(int(left)) if left else 1
                end = clamp(int(right)) if right else total
            except ValueError as exc:
                raise bad_request(
                    f"Plage de pages invalide : « {token} ». Exemple attendu : 1-3, 5, 8-10.",
                    "invalid_ranges",
                ) from exc
            step = 1 if start <= end else -1
            pages.extend(range(start, end + step, step))
            continue
        if token.startswith("last") and token[4:].isdigit():
            pages.append(clamp(total - int(token[4:]) + 1))
            continue
        raise bad_request(
            f"Plage de pages invalide : « {token} ». Exemple attendu : 1-3, 5, 8-10.",
            "invalid_ranges",
        )

    result = pages if not unique else list(dict.fromkeys(pages))
    return [page - 1 for page in result]


def format_ranges(pages: list[int]) -> str:
    if not pages:
        return ""
    ordered = sorted(set(pages))
    parts: list[str] = []
    start = previous = ordered[0]
    for page in ordered[1:]:
        if page == previous + 1:
            previous = page
            continue
        parts.append(str(start) if start == previous else f"{start}-{previous}")
        start = previous = page
    parts.append(str(start) if start == previous else f"{start}-{previous}")
    return ", ".join(parts)
