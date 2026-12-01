"""Add directory navigation to published dossier pages."""
from pathlib import PurePosixPath
import re
from urllib.parse import urlsplit


def on_page_markdown(markdown, *, page, **kwargs):
    path = PurePosixPath(page.file.src_uri)
    if len(path.parts) != 4 or path.parts[0] != "camps":
        return markdown

    markdown = re.sub(r" *:contentReference\[oaicite:\d+\]\{index=\d+\}", "", markdown)
    region = path.parent.name
    actions = [f"[Regional program list](../{region}.md)"]
    website = (page.meta.get("website") or {}).get("canonical_url") or page.meta.get("website_url")
    if website and urlsplit(website).scheme in {"https", "http"}:
        actions.append(f"[Program website](<{website}>)")
    last_verified = (page.meta.get("verification") or {}).get("last_verified")
    if last_verified:
        actions.append(f"Record reviewed {last_verified}")
    if page.meta.get("draft_status") in {"candidate", "candidate_pending"}:
        actions.append("Candidate awaiting review")

    context = " · ".join(actions) + "\n{ .record-context }"
    if not re.search(r"^# ", markdown, flags=re.M):
        title = page.meta.get("name") or page.title
        return f"# {title}\n\n{context}\n\n{markdown}"
    return re.sub(r"^# .+$", lambda m: f"{m.group()}\n\n{context}", markdown, count=1, flags=re.M)
