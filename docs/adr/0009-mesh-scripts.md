# 0009 Meshes made by scripts

- Status: Accepted
- Date: 2026-11-12

## Context

Parametric projects need meshes that follow parameters, e.g. the radius of a disc or the number of layers of a sandwich spring. FElupe makes such meshes in a few lines, and a script that runs with FElupe alone is how its users already work. Mesh tools in the GUI need a model of dimensions and many forms.

## Decision

A mesh made by a script is a command of its own, `mesh.script {name, file, parameters, item, tag, cell_type}`, next to `mesh.import`.

- The script is a **file next to the project**, like a mesh file. It can be edited and run with any editor and Python, or edited in the app.
- It runs with the **parameters of the model** as variables and makes a variable `mesh`: a mesh of FElupe or meshio, or a **dict of names and meshes**, of which one mesh object takes **one item**.
- The generated script calls an embedded helper:

```python
rubber_mesh = run_mesh_script(
    "sandwich_spring.py", {"radius": radius, "layers": layers}, item="rubber"
)
```

- The app makes the mesh in the worker with the same function. A script runs once for all of its items and values of the parameters, and *Solve* takes the mesh that is shown.
- An error of the script is an issue of its mesh object, with the traceback of the script, and blocks *Solve*.

## Consequences

- The viewer, the point sets, the face sets and the jobs use a made mesh like an imported one.
- A project may run Python code of its own. In the browser, Pyodide is a sandbox; the local runtime ([ADR 0014](0014-local-python-runtime.md)) and the MCP server ([ADR 0012](0012-mcp-server.md)) need rules of their own for it. The app names the scripts before it opens such a project.

## Alternatives

- **Code inside the project file:** one file less, but no editor, no `python spring.py` to try it, and long strings in JSON.
- **One mesh object per script with all items:** one command would make several objects, against [ADR 0003](0003-command-interpretation.md).
- **Mesh tools in the GUI instead:** better for structured meshes, but much more work, and a script covers every mesh. They came later, beside the scripts ([ADR 0019](0019-mesh-tools.md)).

## Amendments

- 2026-12-01: A script runs once for all of its items, and *Solve* takes the shown mesh. Before, it ran once per item and again for *Solve*.
- 2027-01-01: The app has a simple editor of the scripts. The code stays in the file, and a script runs only after it is saved. A new mesh script starts with a template in this editor.
