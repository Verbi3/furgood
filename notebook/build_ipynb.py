import nbformat, re, sys
from pathlib import Path
src = (Path(__file__).parent / "furgood.py").read_text()
nb = nbformat.v4.new_notebook(); nb.cells = []
for blk in re.split(r"^# %%", src, flags=re.M)[1:]:
    if blk.startswith(" [markdown]"):
        nb.cells.append(nbformat.v4.new_markdown_cell("\n".join(l[2:] if l.startswith("# ") else l.lstrip("#") for l in blk.split("\n")[1:]).strip()))
    else: nb.cells.append(nbformat.v4.new_code_cell(blk.strip("\n")))
nbformat.write(nb, Path(__file__).parent / "furgood.ipynb")
