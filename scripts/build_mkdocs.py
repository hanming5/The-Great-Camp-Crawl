#!/usr/bin/env python3
"""
Prepare the MkDocs site for building.

Steps:
  1. Copy every camp dossier from camps/ into docs/camps/<country>/<region>/<slug>.md
     so MkDocs can serve them (files must live inside docs_dir).
  2. Re-generate the per-region index pages in docs/camps/ with corrected relative
     links pointing at the copied files rather than ../../../camps/...
  3. Re-write the mkdocs.yml nav so every region appears in the sidebar.

Run before `mkdocs build` or `mkdocs gh-deploy`.
"""
from __future__ import annotations

import json
import os
import re
import shutil
from collections import defaultdict
from html import escape
from pathlib import Path

import yaml  # PyYAML
from lib.common import parse_frontmatter_document

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------

REPO_ROOT = Path(__file__).resolve().parent.parent
# Some dossier names push the full checkout path past Windows' legacy 260-character limit.
if os.name == "nt" and not str(REPO_ROOT).startswith("\\\\?\\"):
    root = str(REPO_ROOT)
    if root.startswith("\\\\"):
        root = "UNC\\" + root[2:]
    REPO_ROOT = Path("\\\\?\\" + root)
CAMPS_ROOT = REPO_ROOT / "camps"
DOCS_ROOT = REPO_ROOT / "docs"
DOCS_CAMPS_ROOT = DOCS_ROOT / "camps"
MKDOCS_YML = REPO_ROOT / "mkdocs.yml"

# ---------------------------------------------------------------------------
# Display-name maps
# ---------------------------------------------------------------------------

COUNTRY_LABELS = {"us": "United States", "canada": "Canada", "mexico": "Mexico"}
COUNTRY_CODES = {"us": "US", "canada": "CA", "mexico": "MX"}
REGION_NAMES = json.loads(
    (REPO_ROOT / "apps/research-ui/frontend/lib/regions.json").read_text(encoding="utf-8")
)


def region_display_name(country: str, region: str) -> str:
    country_code = COUNTRY_CODES.get(country.lower(), country.upper())
    region_code = region.upper()
    return REGION_NAMES.get(country_code, {}).get(region_code, region_code)


def titleize_slug(value: str) -> str:
    return re.sub(r"-+", " ", value).title()


# ---------------------------------------------------------------------------
# Main build logic
# ---------------------------------------------------------------------------


def main(*, indexes_only: bool = False) -> int:
    # ---- Step 0: Clean previously generated camp pages from docs/ ----------
    # Remove individual dossier subdirectories and regional index files so
    # stale entries (regions with no current dossiers) don't cause broken links.
    for country_dir in (DOCS_CAMPS_ROOT / "us", DOCS_CAMPS_ROOT / "canada", DOCS_CAMPS_ROOT / "mexico"):
        if not indexes_only and country_dir.exists():
            for child in country_dir.iterdir():
                if child.is_dir():
                    shutil.rmtree(child)
                elif child.suffix == ".md" and child.name.lower() != "readme.md":
                    child.unlink()

    # ---- Step 1: Discover all camp dossiers --------------------------------

    grouped: dict[tuple[str, str], list[Path]] = defaultdict(list)

    for src in sorted(CAMPS_ROOT.rglob("*.md")):
        if src.name.lower() == "readme.md" or src.name.startswith("sample-"):
            continue
        parts = src.relative_to(CAMPS_ROOT).parts
        if len(parts) < 3:
            continue
        country, region = parts[0], parts[1]
        grouped[(country, region)].append(src)

    # ---- Step 2: Copy dossiers into docs/ and regenerate index pages -------

    for (country, region), src_files in sorted(grouped.items()):
        dest_dir = DOCS_CAMPS_ROOT / country / region
        dest_dir.mkdir(parents=True, exist_ok=True)

        display = region_display_name(country, region)
        country_name = COUNTRY_LABELS.get(country, country.title())
        country_anchor = country_name.lower().replace(" ", "-")
        lines = [
            f"# Programs in {display}",
            "",
            f"[All regions in {country_name}](../index.md#{country_anchor})",
            "",
            "| Program | City or area |",
            "| --- | --- |",
        ]

        rows = []
        for src in src_files:
            document = src.read_text(encoding="utf-8-sig")
            metadata, body = parse_frontmatter_document(document + "\n")
            if not indexes_only:
                dest = dest_dir / src.name
                shutil.copy2(src, dest)
                # MkDocs requires a newline after the closing YAML delimiter.
                if metadata and not body.strip() and not document.endswith("\n"):
                    with dest.open("ab") as fh:
                        fh.write(b"\n")
            name = metadata.get("name") or titleize_slug(src.stem.split("--")[0])
            city = metadata.get("city") or "Unconfirmed"
            pending = metadata.get("draft_status") in {"candidate", "candidate_pending"}
            rows.append((name, city, src.name, pending))

        for name, city, filename, pending in sorted(rows, key=lambda row: (row[0].casefold(), row[1].casefold())):
            label = escape(name, quote=False).replace("|", "&#124;").replace("[", "&#91;").replace("]", "&#93;")
            city_text = escape(city, quote=False).replace("|", "&#124;")
            status = " (candidate awaiting review)" if pending else ""
            lines.append(f"| [{label}]({region}/{filename}){status} | {city_text} |")

        index_path = DOCS_CAMPS_ROOT / country / f"{region}.md"
        index_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
        print(f"  {country}/{region}: {len(src_files)} dossier(s)")

    # ---- Step 3: Regenerate docs/camps/index.md ----------------------------

    root_lines = [
        "# Browse programs by region",
        "",
        "Choose a state or province to read its published research records. The counts include drafts with open questions.",
        "",
    ]
    for country_key in ("us", "canada", "mexico"):
        country_label = COUNTRY_LABELS[country_key]
        regions = sorted(
            (region for c, region in grouped if c == country_key),
            key=lambda region: region_display_name(country_key, region),
        )
        if not regions:
            continue
        root_lines += [f"## {country_label}", "", '<div class="region-links" markdown>', ""]
        for region in regions:
            display = region_display_name(country_key, region)
            count = len(grouped[(country_key, region)])
            unit = "record" if count == 1 else "records"
            root_lines.append(f"- [{display} · {count} {unit}]({country_key}/{region}.md)")
        root_lines += ["", "</div>", ""]

    (DOCS_CAMPS_ROOT / "index.md").write_text("\n".join(root_lines), encoding="utf-8")

    if indexes_only:
        return 0

    assets = DOCS_ROOT / "assets"
    assets.mkdir(exist_ok=True)
    shutil.copy2(REPO_ROOT / "assets/logo.svg", assets / "logo.svg")

    # ---- Step 4: Build the nav section -------------------------------------

    def region_nav_entry(country: str, region: str) -> dict:
        display = region_display_name(country, region)
        return {display: f"camps/{country}/{region}.md"}

    venue_nav: list = [{"Overview": "camps/index.md"}]

    for country_key, country_label in COUNTRY_LABELS.items():
        regions = sorted(
            (region for (c, region) in grouped if c == country_key),
            key=lambda region: region_display_name(country_key, region),
        )
        if not regions:
            continue
        sub = [region_nav_entry(country_key, r) for r in regions]
        venue_nav.append({country_label: sub})

    # ---- Step 5: Rewrite mkdocs.yml nav ------------------------------------

    with open(MKDOCS_YML, encoding="utf-8") as fh:
        config = yaml.safe_load(fh)

    # Ensure docs_dir is set to 'docs' (MkDocs default) and strip any legacy
    # 'docs/' prefixes from existing nav entries so all paths are relative to
    # the docs/ directory consistently.
    config.pop("docs_dir", None)  # let it default to 'docs/'

    def _strip_docs_prefix(nav_list: list) -> list:
        """Recursively strip leading 'docs/' from nav path values."""
        result = []
        for item in nav_list:
            if isinstance(item, dict):
                new_item = {}
                for key, val in item.items():
                    if isinstance(val, str) and val.startswith("docs/"):
                        new_item[key] = val[len("docs/"):]
                    elif isinstance(val, list):
                        new_item[key] = _strip_docs_prefix(val)
                    else:
                        new_item[key] = val
                result.append(new_item)
            else:
                result.append(item)
        return result

    cleaned_nav = _strip_docs_prefix(config.get("nav", []))

    # Replace (or append) the Venue Records entry
    new_nav = []
    replaced = False
    for entry in cleaned_nav:
        if isinstance(entry, dict) and ("Browse programs" in entry or "Venue Records" in entry):
            new_nav.append({"Browse programs": venue_nav})
            replaced = True
        else:
            new_nav.append(entry)

    if not replaced:
        new_nav.append({"Browse programs": venue_nav})

    config["nav"] = new_nav

    with open(MKDOCS_YML, "w", encoding="utf-8") as fh:
        yaml.dump(config, fh, allow_unicode=True, default_flow_style=False, sort_keys=False)

    print("Updated mkdocs.yml nav.")

    total = sum(len(v) for v in grouped.values())
    print(f"\nDone. {total} dossiers copied across {len(grouped)} regions.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
