"""Add directory navigation to published dossier pages."""
from pathlib import PurePosixPath
import re
from urllib.parse import urlsplit


def metadata_summary(info):
    city = ", ".join(filter(None, (info.get("city"), info.get("region_name") or info.get("region"))))
    operator = (info.get("operator") or {}).get("name")
    lines = []
    if city:
        lines.append(f"**Location**  {city}")
    if operator:
        lines.append(f"**Operator**  {operator}")
    sources = info.get("website") or {}
    for label, key in (("Session dates", "session_dates_url"), ("Registration", "admissions_url")):
        url = sources.get(key)
        if url and urlsplit(url).scheme in {"https", "http"}:
            lines.append(f"[{label}](<{url}>)")
    return "\n\n".join(lines)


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
        body = markdown if markdown.strip() else metadata_summary(page.meta)
        return f"# {title}\n\n{context}\n\n{body}"
    return re.sub(r"^# .+$", lambda m: f"{m.group()}\n\n{context}", markdown, count=1, flags=re.M)
