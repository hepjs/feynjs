"""A Sphinx extension: every ``feynman`` code block, in reST or MyST Markdown, is drawn by feynjs.

In ``conf.py``::

    extensions = ["feynjs.sphinx"]

The extension serves the bundled script with the site (nothing is loaded from the network) and
tells Sphinx that ``feynman`` (and ``feynjs``) blocks are plain text, so it does not warn that it cannot highlight
them. Then::

    .. code-block:: feynman

       e- e+ > Z > mu- mu+
"""

from __future__ import annotations

from pathlib import Path

from . import SCRIPT, __version__


def setup(app):
    from pygments.lexers.special import TextLexer

    app.add_lexer("feynman", TextLexer)
    app.add_lexer("feynjs", TextLexer)
    app.connect("builder-inited", _serve_script)
    app.add_config_value("feynjs_studio", False, "html")
    app.add_config_value("feynjs_executable", "feynjs", "html")
    app.connect("doctree-resolved", _static_diagrams)
    return {"version": __version__, "parallel_read_safe": True, "parallel_write_safe": True}


def _serve_script(app):
    if app.config.feynjs_studio:
        return
    app.add_js_file("feynjs.min.js")
    static = str(Path(SCRIPT).parent)
    if static not in app.config.html_static_path:
        app.config.html_static_path.append(static)


def _static_diagrams(app, doctree, docname):
    if not app.config.feynjs_studio or app.builder.format != "html":
        return
    from docutils import nodes
    from .studio import render

    for block in list(doctree.findall(nodes.literal_block)):
        if block.get("language") in ("feynman", "feynjs"):
            svg = render(block.astext(), executable=app.config.feynjs_executable)
            block.replace_self(nodes.raw("", svg, format="html"))
