"""Optional, offline Studio client. Requires the feynjs command on PATH."""
from __future__ import annotations

import json
import subprocess
from itertools import count

_ids = count(1)


def render(source: str, output: str = "svg", *, executable: str = "feynjs", **options):
    """Render with the installed CLI. PDF is binary, structured results are dictionaries or lists."""
    if output not in ("svg", "pdf", "tikz", "picture", "inspect", "scene", "layout", "job"):
        raise ValueError(f"Unsupported output {output}")
    request = {"schemaVersion": 1, "source": source, "options": options, "prefix": f"studio{next(_ids)}"}
    result = subprocess.run(
        [executable, "studio", output],
        input=json.dumps(request).encode("utf-8"), capture_output=True, timeout=60,
    )
    if result.returncode:
        raise ValueError(result.stderr.decode("utf-8", "replace").strip())
    if output == "pdf":
        return result.stdout
    value = result.stdout.decode("utf-8")
    return value if output in ("svg", "tikz", "picture") else json.loads(value)


class StudioDiagram:
    """Display a standalone SVG in a notebook without injecting a browser runtime."""

    def __init__(self, source: str, **options):
        self.source = source
        self.options = options

    def _repr_svg_(self):
        return render(self.source, **self.options)
