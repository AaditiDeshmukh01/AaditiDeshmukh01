#!/usr/bin/env python3
"""Generate dark-themed GitHub profile language SVGs from the GitHub REST API.

Uses only the Python standard library so no pip install is needed in GitHub Actions.
Reads public non-fork repositories for a GitHub user, sums language byte counts,
and writes:
  - assets/radar.svg      (top 5 languages radar chart)
  - assets/languages.svg  (stacked summary bar + per-language percentage bars)
"""

from __future__ import annotations

import argparse
import html
import json
import math
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

API_BASE = "https://api.github.com"
DEFAULT_USERNAME = "AaditiDeshmukh01"
TOP_N = 5

CARD_WIDTH = 440
CARD_HEIGHT = 390
BG_COLOR = "#0b0e14"
BORDER_COLOR = "#e6edf3"
TRACK_COLOR = "#21262d"
GRID_COLOR = "#2d333b"
TEXT_COLOR = "#f0f6fc"
MUTED_COLOR = "#8b949e"
MINT_COLOR = "#39d99a"
MINT_LIGHT = "#62f0b8"

SANS_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif'

# High-contrast dark-mode language colors inspired by the profile card palette.
LANGUAGE_COLORS: dict[str, str] = {
    "HTML": "#f05a3e",
    "TypeScript": "#8b5cf6",
    "Python": "#3b82f6",
    "CSS": "#ec4899",
    "JavaScript": "#facc15",
    "Jupyter Notebook": "#f97316",
    "Shell": "#4ade80",
    "SQL": "#e879f9",
    "PLpgSQL": "#f05a3e",
    "Java": "#fb923c",
    "C": "#94a3b8",
    "C++": "#f43f5e",
    "Go": "#38bdf8",
    "Rust": "#f59e0b",
    "Markdown": "#60a5fa",
    "Dockerfile": "#22d3ee",
}

FALLBACK_COLORS = ["#f05a3e", "#8b5cf6", "#3b82f6", "#ec4899", "#facc15"]


def get_language_color(language: str, index: int) -> str:
    return LANGUAGE_COLORS.get(language, FALLBACK_COLORS[index % len(FALLBACK_COLORS)])


def format_percent(pct: float) -> str:
    if pct >= 10:
        return f"{pct:.0f}%"
    return f"{pct:.1f}%"


def parse_next_link(link_header: str | None) -> str | None:
    if not link_header:
        return None
    for part in link_header.split(","):
        pieces = part.strip().split(";")
        if len(pieces) < 2:
            continue
        url_part = pieces[0].strip()
        rel_part = pieces[1].strip()
        if rel_part == 'rel="next"' and url_part.startswith("<") and url_part.endswith(">"):
            return url_part[1:-1]
    return None


def github_get_json(url: str, token: str | None) -> tuple[Any, str | None]:
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "AaditiDeshmukh01-profile-stats",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"

    request = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            body = response.read().decode("utf-8")
            return json.loads(body), response.headers.get("Link")
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"GitHub API error {exc.code} for {url}: {detail}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Network error contacting GitHub API ({url}): {exc.reason}") from exc


def fetch_language_totals(username: str, token: str | None) -> tuple[dict[str, int], int]:
    """Return (language_bytes_map, non_fork_repo_count) across all public non-fork repos."""
    totals: dict[str, int] = {}
    repo_count = 0
    next_url: str | None = f"{API_BASE}/users/{username}/repos?type=owner&per_page=100"

    while next_url:
        repos, link_header = github_get_json(next_url, token)
        if not isinstance(repos, list):
            raise RuntimeError(f"Unexpected repository list payload: {type(repos).__name__}")

        for repo in repos:
            if repo.get("fork") or repo.get("private"):
                continue
            repo_count += 1
            languages_url = repo.get("languages_url")
            if not languages_url:
                continue
            repo_langs, _ = github_get_json(languages_url, token)
            if not isinstance(repo_langs, dict):
                continue
            for lang, byte_count in repo_langs.items():
                if isinstance(byte_count, int) and byte_count > 0:
                    totals[lang] = totals.get(lang, 0) + byte_count

        next_url = parse_next_link(link_header)

    return totals, repo_count


def card_frame(title: str, subtitle: str, body: str) -> str:
    safe_title = html.escape(title)
    safe_sub = html.escape(subtitle)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{CARD_WIDTH}" height="{CARD_HEIGHT}" '
        f'viewBox="0 0 {CARD_WIDTH} {CARD_HEIGHT}" role="img" aria-label="{safe_title}">\n'
        f'  <title>{safe_title}</title>\n'
        f'  <desc>{safe_sub}</desc>\n'
        f'  <rect x="1" y="1" width="{CARD_WIDTH - 2}" height="{CARD_HEIGHT - 2}" '
        f'rx="10" fill="{BG_COLOR}" stroke="{BORDER_COLOR}" stroke-width="1.2" />\n'
        f'  <text x="22" y="34" font-family=\'{SANS_FONT}\' font-size="16.5" '
        f'font-weight="600" fill="{MINT_COLOR}">{safe_title}</text>\n'
        f'{body}\n'
        f'</svg>\n'
    )


def render_empty_state(title: str, message: str) -> str:
    safe_msg = html.escape(message)
    body = (
        f'  <text x="{CARD_WIDTH / 2:.1f}" y="{CARD_HEIGHT / 2:.1f}" text-anchor="middle" '
        f'font-family=\'{SANS_FONT}\' font-size="13.5" fill="{MUTED_COLOR}">{safe_msg}</text>'
    )
    return card_frame(title, message, body)


def render_radar_svg(top_langs: list[tuple[str, int, float]]) -> str:
    if not top_langs:
        return render_empty_state("Language Radar", "No public language data found yet.")

    cx = CARD_WIDTH / 2
    cy = 216.0
    max_radius = 102.0
    n = len(top_langs)

    # For fewer than 3 languages, draw clean concentric rings + radial spokes for those axes
    axes = max(n, 3)
    angles = [-math.pi / 2 + (2 * math.pi * i) / axes for i in range(axes)]

    grid_parts: list[str] = []
    for level in (0.25, 0.5, 0.75, 1.0):
        r = max_radius * level
        points = [f"{cx + r * math.cos(a):.1f},{cy + r * math.sin(a):.1f}" for a in angles]
        grid_parts.append(
            f'  <polygon points="{" ".join(points)}" fill="none" stroke="{GRID_COLOR}" stroke-width="1" />'
        )

    for a in angles:
        x2 = cx + max_radius * math.cos(a)
        y2 = cy + max_radius * math.sin(a)
        grid_parts.append(
            f'  <line x1="{cx:.1f}" y1="{cy:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" '
            f'stroke="{GRID_COLOR}" stroke-width="1" />'
        )

    max_bytes = max(count for _, count, _ in top_langs)
    data_points: list[tuple[float, float]] = []
    for i, (_, byte_count, _) in enumerate(top_langs):
        ratio = byte_count / max_bytes if max_bytes > 0 else 0.0
        r = max_radius * ratio
        a = angles[i]
        data_points.append((cx + r * math.cos(a), cy + r * math.sin(a)))

    shape_parts: list[str] = []
    if len(data_points) >= 3:
        pts_str = " ".join(f"{x:.1f},{y:.1f}" for x, y in data_points)
        shape_parts.append(
            f'  <polygon points="{pts_str}" fill="{MINT_COLOR}" fill-opacity="0.22" '
            f'stroke="{MINT_COLOR}" stroke-width="2.2" stroke-linejoin="round" />'
        )
    elif len(data_points) == 2:
        (x1, y1), (x2, y2) = data_points
        shape_parts.append(
            f'  <line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" '
            f'stroke="{MINT_COLOR}" stroke-width="2.2" stroke-linecap="round" />'
        )

    for x, y in data_points:
        shape_parts.append(
            f'  <circle cx="{x:.1f}" cy="{y:.1f}" r="3.8" fill="{MINT_LIGHT}" '
            f'stroke="{BG_COLOR}" stroke-width="1" />'
        )

    label_parts: list[str] = []
    for i, (lang, _, pct) in enumerate(top_langs):
        a = angles[i]
        cos_a = math.cos(a)
        sin_a = math.sin(a)
        vx = cx + (max_radius + 14) * cos_a
        vy = cy + (max_radius + 14) * sin_a

        if abs(cos_a) < 0.25:
            anchor = "middle"
            lx = vx
            ly = vy - 2 if sin_a < 0 else vy + 14
        elif cos_a > 0:
            anchor = "start"
            lx = vx + 2
            ly = vy + 4 if sin_a < 0.4 else vy + 12
        else:
            anchor = "end"
            lx = vx - 2
            ly = vy + 4 if sin_a < 0.4 else vy + 12

        safe_lang = html.escape(lang)
        label_parts.append(
            f'  <text x="{lx:.1f}" y="{ly:.1f}" text-anchor="{anchor}" '
            f'font-family=\'{SANS_FONT}\' font-size="12.5" font-weight="500" '
            f'fill="{TEXT_COLOR}">{safe_lang}</text>'
        )
        # Keep aria subtitle informative with exact percentages
        _ = pct

    summary = ", ".join(f"{lang} {format_percent(pct)}" for lang, _, pct in top_langs)
    body = "\n".join(grid_parts + shape_parts + label_parts)
    return card_frame("Language Radar", f"Top languages: {summary}", body)


def render_languages_svg(top_langs: list[tuple[str, int, float]], total_bytes: int) -> str:
    if not top_langs or total_bytes <= 0:
        return render_empty_state("Top Languages", "No public language data found yet.")

    bar_x = 22.0
    bar_w = CARD_WIDTH - 44.0
    stacked_y = 56.0
    stacked_h = 11.0

    # Stacked summary bar normalized across the displayed top languages
    top_sum = sum(byte_count for _, byte_count, _ in top_langs)
    seg_x = bar_x
    segments: list[str] = [
        '  <defs>',
        f'    <clipPath id="stacked-clip">',
        f'      <rect x="{bar_x:.1f}" y="{stacked_y:.1f}" width="{bar_w:.1f}" height="{stacked_h:.1f}" rx="5.5" />',
        '    </clipPath>',
        '  </defs>',
        f'  <rect x="{bar_x:.1f}" y="{stacked_y:.1f}" width="{bar_w:.1f}" height="{stacked_h:.1f}" rx="5.5" fill="{TRACK_COLOR}" />',
        '  <g clip-path="url(#stacked-clip)">',
    ]

    for i, (_, byte_count, _) in enumerate(top_langs):
        seg_w = (byte_count / top_sum) * bar_w if top_sum > 0 else 0.0
        # Ensure the final segment closes cleanly to the right edge with no rounding gap
        if i == len(top_langs) - 1:
            seg_w = max(0.0, (bar_x + bar_w) - seg_x)
        color = get_language_color(top_langs[i][0], i)
        segments.append(
            f'    <rect x="{seg_x:.2f}" y="{stacked_y:.1f}" width="{seg_w:.2f}" height="{stacked_h:.1f}" fill="{color}" />'
        )
        seg_x += seg_w
    segments.append("  </g>")

    rows: list[str] = []
    start_y = 104.0
    row_step = 54.0
    for i, (lang, _, pct) in enumerate(top_langs):
        y = start_y + i * row_step
        color = get_language_color(lang, i)
        safe_lang = html.escape(lang)
        pct_label = format_percent(pct)
        fill_w = max(4.0, (pct / 100.0) * bar_w) if pct > 0 else 0.0

        rows.append(
            f'  <circle cx="{bar_x + 5:.1f}" cy="{y:.1f}" r="4.8" fill="{color}" />\n'
            f'  <text x="{bar_x + 17:.1f}" y="{y + 4.5:.1f}" font-family=\'{SANS_FONT}\' '
            f'font-size="13.5" font-weight="500" fill="{TEXT_COLOR}">{safe_lang}</text>\n'
            f'  <text x="{bar_x + bar_w:.1f}" y="{y + 4.5:.1f}" text-anchor="end" '
            f'font-family=\'{SANS_FONT}\' font-size="13" font-weight="600" fill="{MINT_COLOR}">{pct_label}</text>\n'
            f'  <rect x="{bar_x:.1f}" y="{y + 14:.1f}" width="{bar_w:.1f}" height="7" rx="3.5" fill="{TRACK_COLOR}" />\n'
            f'  <rect x="{bar_x:.1f}" y="{y + 14:.1f}" width="{fill_w:.2f}" height="7" rx="3.5" fill="{color}" />'
        )

    summary = ", ".join(f"{lang} {format_percent(pct)}" for lang, _, pct in top_langs)
    body = "\n".join(segments + rows)
    return card_frame("Top Languages", f"Language breakdown: {summary}", body)


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate GitHub profile language SVGs.")
    parser.add_argument("--username", default=DEFAULT_USERNAME, help="GitHub username")
    parser.add_argument(
        "--output-dir",
        default=str(Path(__file__).resolve().parent.parent / "assets"),
        help="Directory to write radar.svg and languages.svg",
    )
    args = parser.parse_args()

    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    totals, repo_count = fetch_language_totals(args.username, token)
    total_bytes = sum(totals.values())

    sorted_langs = sorted(totals.items(), key=lambda item: item[1], reverse=True)[:TOP_N]
    top_langs = [
        (lang, byte_count, (byte_count / total_bytes) * 100.0 if total_bytes > 0 else 0.0)
        for lang, byte_count in sorted_langs
    ]

    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    radar_path = output_dir / "radar.svg"
    languages_path = output_dir / "languages.svg"
    radar_path.write_text(render_radar_svg(top_langs), encoding="utf-8")
    languages_path.write_text(render_languages_svg(top_langs, total_bytes), encoding="utf-8")

    print(f"Scanned {repo_count} public non-fork repositories for {args.username}.")
    print(f"Total language bytes: {total_bytes}")
    for lang, byte_count, pct in top_langs:
        print(f"  - {lang}: {byte_count} bytes ({pct:.2f}%)")
    print(f"Wrote {radar_path}")
    print(f"Wrote {languages_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
