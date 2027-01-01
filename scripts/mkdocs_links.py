"""MkDocs hook: make links that leave ``docs/`` work on the site as they do on GitHub."""
from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from mkdocs.structure.files import File, Files

ROOT = Path(__file__).resolve().parents[1]
PICTURES = {".svg", ".png", ".jpg", ".webp", ".gif"}


def on_files(files: Files, config: Any, **_: Any) -> Files:
    """Publish the pictures of ``assets/`` with the site."""
    for picture in sorted((ROOT / "assets").iterdir()):
        if picture.suffix in PICTURES:
            files.append(File.generated(config, f"assets/{picture.name}", abs_src_path=str(picture)))
    return files


def on_page_markdown(markdown: str, config: Any, **_: Any) -> str:
    """Point ``../assets/`` at the published pictures and every other ``../`` link at the repository."""
    markdown = markdown.replace("](../assets/", "](assets/")
    return re.sub(r"\]\(\.\./", f"]({config['repo_url']}/blob/main/", markdown)
