"""Check each published dossier's navigation, source link and review date after a build."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

from build_mkdocs import CAMPS_ROOT, REPO_ROOT, parse_frontmatter_document


class RecordContext(HTMLParser):
    def __init__(self):
        super().__init__()
        self.active = False
        self.links: list[str] = []
        self.text: list[str] = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "p":
            self.active = "record-context" in attrs.get("class", "").split()
        elif self.active and tag == "a":
            self.links.append(attrs.get("href", ""))

    def handle_endtag(self, tag):
        if tag == "p":
            self.active = False

    def handle_data(self, data):
        if self.active:
            self.text.append(data)


def verify_dossier(source: Path, page: Path) -> None:
    info, _ = parse_frontmatter_document(source.read_text(encoding="utf-8-sig") + "\n")
    context = RecordContext()
    context.feed(page.read_text(encoding="utf-8"))
    if not context.links:
        raise ValueError(f"{source.name}: missing regional directory link")
    regional_link = urlsplit(context.links[0])
    target = (page.parent / unquote(regional_link.path)).resolve()
    if regional_link.netloc or regional_link.scheme or target != page.parent.parent or not (target / "index.html").is_file():
        raise ValueError(f"{source.name}: broken regional directory link {context.links[0]!r}")

    website = (info.get("website") or {}).get("canonical_url") or info.get("website_url")
    expected = [website] if website and urlsplit(website).scheme in {"http", "https"} else []
    if context.links[1:] != expected:
        raise ValueError(f"{source.name}: program website differs from the dossier")
    reviewed = (info.get("verification") or {}).get("last_verified")
    text = "".join(context.text)
    if (reviewed and f"Record reviewed {reviewed}" not in text) or (not reviewed and "Record reviewed" in text):
        raise ValueError(f"{source.name}: rendered review date differs from the dossier")


if __name__ == "__main__":
    published = REPO_ROOT / "site/camps"
    checked = 0
    for source in CAMPS_ROOT.glob("*/*/*.md"):
        if source.name.lower() == "readme.md" or source.name.startswith("sample-"):
            continue
        page = published / source.relative_to(CAMPS_ROOT).with_suffix("") / "index.html"
        verify_dossier(source, page)
        checked += 1
    if not checked:
        raise SystemExit("No camp dossiers found to verify")
    print(f"Verified regional links, program websites and review dates in {checked} rendered dossiers.")
