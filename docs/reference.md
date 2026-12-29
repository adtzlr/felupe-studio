# Command reference

<!-- Generated from python/felupe_studio/commands.schema.json by
     `python docs/make_reference.py`. Do not edit. -->

Every command of a project creates one named object. The [user guide](guide.md) shows how the commands work together, [commands.md](commands.md) how they become a FElupe script.

A project file is a JSON document `{"schema_version": 5, "commands": [...]}`. Every command has the key `command` and a unique `name`; other commands reference the object by its name. Older project files are migrated when they are opened.

## Names

Name of an object, unique within the command list. Used as a Python identifier in the generated script; at most 24 characters keep the script readable.

A name matches `^[A-Za-z_][A-Za-z0-9_]*$` and has at most 24 characters. Reserved, because the script uses them: `BOUNDARY_REGIONS`, `BoundarySwitch`, `CELL_POINTS`, `CONDENSED`, `CORNERS`, `CylindricalCurve`, `CylindricalCurvePlugin`, `DIMENSIONS`, `EDGES`, `Held`, `REGIONS`, `SCRIPT_RUNS`, `SimpleNamespace`, `SolidBodyContact`, `StepTimes`, `TABLE_DELIMITERS`, `TABLE_SAMPLE`, `_table_decimal`, `_table_names`, `_table_numbers`, `_table_score`, `base_vectors`, `boundaries`, `boundary_faces`, `boundary_switch`, `cell_volumes`, `condensed_region`, `control_points`, `convert_cells`, `corner_cells`, `embed`, `felupe_faer`, `fem`, `field`, `fields_without_volume`, `has_volume`, `hold_dual_fields`, `iterative_solver`, `material_function`, `meshio`, `mixed_field`, `mixed_region`, `nearly_incompressible`, `nonnegative_radii`, `np`, `oriented`, `pick`, `points`, `points_at`, `present`, `pypardiso`, `read_table`, `recomputed_results`, `restored`, `run_material_script`, `run_mesh_script`, `run_script`, `script_mesh`, `single_point`, `single_precision`, `solid_points`, `solid_types`, `spsolve`, `state_of`, `states`, `surface_points`, `table_columns`, `table_format`, `table_number`, `table_split`, `table_text`, `tags_of`, `time_step`, `vertex_region`, `volume_cells`, `with_volume`; names starting with `field_`, `solid_`, `region_`, `ramp_`, `table_`; and the keywords of Python.

## Expressions

A number of a command (*or an expression* below) may be an expression of the parameters as a string, e.g. `"end": "0.25 * layers * height"` (#242, [ADR 0013](adr/0013-expressions-of-parameters.md)): numbers, the names of the parameters, `pi`, `+ - * / **`, parentheses and the functions `sqrt`, `exp`, `log`, `sin`, `cos`, `tan`, `abs`, `round` (a half up), `min` and `max`. It is evaluated with the values of the parameters, the script shows it as written. A parameter whose value is an expression is a derived parameter ([ADR 0021](adr/0021-derived-parameters.md)). The range and the step of `parameter.add`, the numbers that name things (a tag, ids) and the decimals of `mesh.merge` are numbers. See [Expressions of parameters](commands.md#expressions-of-parameters).

## Commands

- [`model.settings`](#modelsettings): The settings of the model, at most once.
- [`parameter.add`](#parameteradd): A parameter of the model: a number, e.g. a dimension or the number of cells of a mesh made by a script, or a derived parameter, an expression of other parameters (ADR 0021).
- [`mesh.import`](#meshimport): Import a mesh file (read with meshio).
- [`mesh.script`](#meshscript): A mesh made by a Python script next to the project, e.g. with the mesh tools of FElupe.
- [`mesh.generate`](#meshgenerate): A mesh made by a mesh tool of FElupe (ADR 0019): a primitive like a line, a rectangle or a cube, or an operation on meshes of the model before (made by tools, of files or of scripts), like expand or revolve.
- [`mesh.merge`](#meshmerge): Merge points of the sections whose coordinates agree to the given number of decimals (fem.field.merge(..., decimals)).
- [`cellset.from_tag`](#cellsetfrom_tag): Cell set of all cells of a mesh with the given tag value: of a mesh imported with a tag, or of a mesh made by tools of such meshes, which keep their tags.
- [`cellset.from_file`](#cellsetfrom_file): Cell set of all cells of a mesh.
- [`material.add`](#materialadd): Add a material to the material library.
- [`material.script`](#materialscript): A user-defined material of a Python file next to the project (ADR 0025), like a mesh script.
- [`measurement.import`](#measurementimport): A measurement of a CSV file next to the project, like a mesh file (ADR 0029): the stretches and the normal forces per undeformed area of a load case of a test, read from two columns of the file and converted, e.g. from a displacement with the gauge length and from a force with the cross section.
- [`section.add`](#sectionadd): Assign a material and a formulation to a cell set.
- [`pointset.add`](#pointsetadd): Points of the merged mesh selected by a plane, at a bound of the meshes, on a cylinder, on the outer surface, of the cells of a section, by the coordinates of points or by point ids.
- [`point.add`](#pointadd): A control point that is not a node of the meshes, e.g. the center point of a multi-point constraint.
- [`rigid.add`](#rigidadd): A rigid surface (#219): a reference point with a plane or a cylinder.
- [`faceset.add`](#facesetadd): Faces of the boundary of a section, e.g. for a pressure: on a plane, or the faces with the given centers (picked in the viewport).
- [`boundary.add`](#boundaryadd): Prescribe displacement components of a point set (fem.Boundary).
- [`loadcase.add`](#loadcaseadd): A load case of FElupe (fem.dof) on the merged field: the boundaries of a standard test.
- [`symmetry.add`](#symmetryadd): Symmetry planes normal to x, y or z (fem.dof.symmetry): on a plane, the displacement component normal to it is zero and the components in the plane are free.
- [`mpc.add`](#mpcadd): A multi-point constraint (fem.MultiPointConstraint): the points of a point set follow a center point rigidly, connected by a penalty.
- [`cartesian.add`](#cartesianadd): A Cartesian constraint (fem.CartesianConstraint, #421): the points of a point set held or moved in the directions of a rotated coordinate system by a penalty, the other directions free, e.g. points that slide on an inclined plane.
- [`cylindrical.add`](#cylindricaladd): A cylindrical constraint (fem.CylindricalConstraint, #422): the points of a point set held or moved radially, around and along an axis by a penalty, the other directions free, e.g. points that slide in a rigid sleeve (radially only) or the end of a bushing that is turned (around the axis).
- [`contact.add`](#contactadd): A contact of points with a rigid surface (#220): fem.ContactRigidPlane or fem.ContactRigidCylinder, an item of the steps like the constraints.
- [`bodycontact.add`](#bodycontactadd): A contact between the surfaces of solid bodies (felupe-contact, #462, ADR 0026): of two sections, of the bodies of the mesh of one section, or of a body with itself.
- [`load.add`](#loadadd): A point load (fem.PointLoad): a force at every point of a point set or at a control point, an item of the steps.
- [`pressure.add`](#pressureadd): A pressure on the faces of a face set (fem.SolidBodyPressure), an item of the steps: a force per deformed area, normal to the faces.
- [`surfaceload.add`](#surfaceloadadd): A surface load on the faces of a face set (fem.SolidBodyForce on the boundary region of the face set), an item of the steps: a force per undeformed area in a given direction (a traction), or a total force spread over the undeformed area of the faces.
- [`bodyforce.add`](#bodyforceadd): A body force on the cells of a section (fem.SolidBodyForce), an item of the steps: a force per undeformed volume, the density times an acceleration, e.g. the weight of the section under gravity.
- [`step.add`](#stepadd): A step with its items and boundaries (all by default), optionally ramping items, each with its own values (fem.Step).
- [`job.add`](#jobadd): A job evaluating steps one after another (fem.Job), from the undeformed model or from the end of an earlier job (start, #572).

### `model.settings`

The settings of the model, at most once. The units say what the numbers mean: FElupe has no units, nothing is converted.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `analysis` | `3d`, `plane-strain` or `axisymmetric` |  | The type of the model: 3D (the default) or 2D, as plane strain (fem.FieldPlaneStrain, the forces per unit thickness) or axisymmetric (fem.FieldAxisymmetric: x is the axis of rotation, y the radius, the forces are the totals over the circumference). A 2D model has 2D cells (triangles and quads) and the components x and y. |
| `precision` | `double` or `single` |  | The precision of the model (ADR 0016): double (float64, the default) or single (float32: the regions, the fields, the stresses and the linear equation system in half the memory). The accuracy of single precision depends on the model: the results of a job have an estimate of the round-off of the forces relative to the reaction forces; stiff parts bonded to soft ones, e.g. steel to rubber, need double precision. |
| `units` | object |  | The units of lengths and forces, which give the units of the stresses (e.g. mm and N give MPa). Without units, the numbers have none. |
| `units.length` | `mm` or `m` | yes | Unit of the coordinates and the displacements. |
| `units.force` | `N` or `kN` | yes | Unit of the forces. |

### `parameter.add`

A parameter of the model: a number, e.g. a dimension or the number of cells of a mesh made by a script, or a derived parameter, an expression of other parameters (ADR 0021). The generated script defines it as a variable at its top.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `value` | number (or an expression) | yes | The value of the parameter: a number, or an expression of other parameters (a derived parameter, ADR 0021), e.g. layers * height + (layers - 1) * sheet. A derived parameter is computed: it has no min, max and step. |
| `quantity` | `length`, `force`, `stress` or `time` |  | The physical quantity of the value, for its unit of the model settings (e.g. mm for a length). Without it, the value has no unit. |
| `min` | number |  | The smallest value. |
| `max` | number |  | The largest value. |
| `step` | number > 0 |  | The step of the value, e.g. of a slider. |
| `integer` | boolean |  | The value is an integer, e.g. a number of layers or cells (default false); the range and the step are integers too. |
| `description` | string |  | What the parameter is, in a few words, e.g. Radius of the disc. |

### `mesh.import`

Import a mesh file (read with meshio).

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `file` | string | yes | File name of the mesh, e.g. specimen.vtu. |
| `tag` | string |  | Name of an integer cell data array used to split the mesh into cell sets, e.g. material or gmsh:physical. The mesh tools keep the tags of the cells, also of a construction mesh. |
| `cell_type` | `tetra`, `tetra10`, `hexahedron`, `hexahedron20`, `hexahedron27`, `triangle`, `triangle6`, `quad`, `quad8` or `quad9` |  | Type of the solid cells to import, if the file has more than one (one mesh per cell type). The 2D cells of a 3D model are a construction mesh, e.g. a profile to revolve or expand, without cell sets. |
| `scale` | number > 0 (or an expression) |  | Factor of the coordinates of the points, e.g. 1000 for a mesh in m of a model in mm. The points are multiplied after reading, before the cell sets; point sets and points are in the scaled coordinates. Default `1`. |
| `color` | string |  | An own color of a mesh, a cell set or a section in the viewport (Color by: Meshes, Cell sets or Sections) and its legend, as #rrggbb, e.g. #7f8c8d; without it, the color of its position among the objects of its kind in the model. A property of the model, not of the script: the generated script is the same. |

### `mesh.script`

A mesh made by a Python script next to the project, e.g. with the mesh tools of FElupe. The script runs with the parameters of the model as variables and makes a variable mesh: a fem.Mesh, a fem.MeshContainer, a meshio.Mesh or a dict of names and meshes (one mesh object per item).

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `file` | string | yes | File name of the script, e.g. bushing.py. |
| `parameters` | names of parameters (unique) |  | The parameters of the model that the script gets as variables (default: all). |
| `item` | string |  | The item of a dict of meshes, e.g. soft. |
| `tag` | string |  | Name of an integer cell data array of a meshio.Mesh used to split the mesh into cell sets. The mesh tools keep the tags of the cells, also of a construction mesh. |
| `cell_type` | `tetra`, `tetra10`, `hexahedron`, `hexahedron20`, `hexahedron27`, `triangle`, `triangle6`, `quad`, `quad8` or `quad9` |  | Type of the solid cells to take, if the mesh has more than one. The 2D cells of a 3D model are a construction mesh, e.g. a profile to revolve or expand, without cell sets. |
| `color` | string |  | An own color of a mesh, a cell set or a section in the viewport (Color by: Meshes, Cell sets or Sections) and its legend, as #rrggbb, e.g. #7f8c8d; without it, the color of its position among the objects of its kind in the model. A property of the model, not of the script: the generated script is the same. |

### `mesh.generate`

A mesh made by a mesh tool of FElupe (ADR 0019): a primitive like a line, a rectangle or a cube, or an operation on meshes of the model before (made by tools, of files or of scripts), like expand or revolve. Every tool is a definition below (the registry of the mesh tools): its label, its FElupe call, the dimensions of its points and its cells and its cell type (x-dimension), and its parameters. A mesh whose points and cells have the dimension of the model can have cell sets; a lower one is a construction mesh. An operation keeps the cell tags of the meshes it takes: a stack concatenates them, expand, revolve, fill_between and extrude repeat those of their first mesh per layer of cells, triangulate once per cell of it for each triangle or tetra of the cell, subdivide per layer of cells like expand, and convert and convert_cells keep them, one cell per cell.

Every variant has a `name`, the name of the object.

#### Point (`tool: "Point"`)

A point (fem.mesh.Point): one vertex with one coordinate.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `a` (a) | number | yes | The coordinate of the point. Default `0`. |

#### Line (`tool: "Line"`)

A line along x (fem.mesh.Line): line cells between n points from a to b.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `a` (a) | number | yes | The coordinate of the start. Default `0`. |
| `b` (b) | number | yes | The coordinate of the end, larger than a. Default `1`. |
| `n` (n) | integer ≥ 2 | yes | The number of points (at least 2). Default `2`. |

#### Rectangle (`tool: "Rectangle"`)

A rectangle in the xy-plane (fem.Rectangle): quads between the corners a and b, with n points per axis.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `a` (a) | list of 2 numbers | yes | The corner with the smallest coordinates x and y. Default `[0, 0]`. |
| `b` (b) | list of 2 numbers | yes | The corner with the largest coordinates x and y. Default `[1, 1]`. |
| `n` (n) | list of 2 integers ≥ 2 | yes | The number of points per axis x and y (at least 2). Default `[2, 2]`. |

#### Cube (`tool: "Cube"`)

A cube (fem.Cube): hexahedrons between the corners a and b, with n points per axis.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `a` (a) | list of 3 numbers | yes | The corner with the smallest coordinates x, y and z. Default `[0, 0, 0]`. |
| `b` (b) | list of 3 numbers | yes | The corner with the largest coordinates x, y and z. Default `[1, 1, 1]`. |
| `n` (n) | list of 3 integers ≥ 2 | yes | The number of points per axis x, y and z (at least 2). Default `[2, 2, 2]`. |

#### Circle (`tool: "Circle"`)

A circle in the xy-plane (fem.Circle): quads in quarters of a circle about the centerpoint, each with a square inside, with n points on the edges of a quarter. The sections are the start angles of the quarters, e.g. 0 for a quarter circle or 0, 90, 180, 270 for a full circle.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `radius` (radius) | number > 0 | yes | The radius of the circle. Default `1`. |
| `centerpoint` (centerpoint) | list of 2 numbers | yes | The center of the circle, x and y. Default `[0, 0]`. |
| `n` (n) | integer ≥ 2 | yes | The number of points on the edges of a quarter (at least 2). Default `2`. |
| `sections` (sections) | list of 1 to 4 numbers | yes | The start angles of the quarters in degrees, at least 90 apart, e.g. 0 for a quarter circle or 0, 90, 180, 270 for a full circle. Default `[0, 90, 180, 270]`. |

#### Triangle (`tool: "Triangle"`)

A triangle in the xy-plane (fem.mesh.Triangle): three quad sections between the corners a, b and c, counterclockwise, with n points on the edges of a section.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `a` (a) | list of 2 numbers | yes | The first corner, x and y. Default `[0, 0]`. |
| `b` (b) | list of 2 numbers | yes | The second corner, x and y, counterclockwise from a. Default `[1, 0]`. |
| `c` (c) | list of 2 numbers | yes | The third corner, x and y, counterclockwise from b. Default `[0, 1]`. |
| `n` (n) | integer ≥ 2 | yes | The number of points on the edges of a section (at least 2). Default `2`. |

#### Expand (`tool: "expand"`)

Expand a mesh along a new axis (mesh.expand): a point to a line, a line to quads in the xy-plane, quads to hexahedrons along z, with n points over the length z.

Inputs (`inputs`): one mesh. The mesh that the tool takes: a mesh of the model before, made by a tool, of a file or of a script.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `n` (n) | integer ≥ 2 | yes | The number of points along the new axis (at least 2). Default `11`. |
| `z` (z) | number > 0 | yes | The length along the new axis. Default `1`. |

#### Revolve (`tool: "revolve"`)

Revolve a mesh about an axis (mesh.revolve): a point to a line, a line to quads, quads to hexahedrons, with n points over the angle phi.

Inputs (`inputs`): one mesh. The mesh that the tool takes: a mesh of the model before, made by a tool, of a file or of a script.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `n` (n) | integer ≥ 2 | yes | The number of points over the angle (at least 2). Default `11`. |
| `phi` (φ) | number > 0, ≤ 360 | yes | The angle of revolution in degrees, at most 360. Default `180`. |
| `axis` (axis) | axis: `x`, `y` or `z` | yes | The axis of revolution. Default `x`. |

#### Embed (`tool: "embed"`)

Embed a mesh into one dimension more (embed, e.g. np.pad of the points): its points get the coordinate value of the new axis, its cells stay, e.g. a line into the plane y = value.

Inputs (`inputs`): one mesh. The mesh that the tool takes: a mesh of the model before, made by a tool, of a file or of a script.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `value` (value) | number | yes | The coordinate of the points on the new axis. Default `0`. |

#### Translate (`tool: "translate"`)

Move a mesh along an axis (mesh.translate).

Inputs (`inputs`): one mesh. The mesh that the tool takes: a mesh of the model before, made by a tool, of a file or of a script.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `move` (move) | number | yes | The distance along the axis. Default `0`. |
| `axis` (axis) | axis: `x`, `y` or `z` | yes | The axis of the move. Default `x`. |

#### Rotate (`tool: "rotate"`)

Rotate a mesh about an axis through a center (mesh.rotate); a mesh of 2D points turns about z.

Inputs (`inputs`): one mesh. The mesh that the tool takes: a mesh of the model before, made by a tool, of a file or of a script.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `angle_deg` (angle) | number | yes | The angle of rotation in degrees. Default `0`. |
| `axis` (axis) | axis: `x`, `y` or `z` | yes | The axis of rotation. Default `z`. |
| `center` (center) | list of 2 to 3 numbers |  | The center of rotation, one coordinate per dimension of the points (default: the origin). |

#### Mirror (`tool: "mirror"`)

Mirror a mesh at a plane normal to an axis (mesh.mirror), at the coordinate value of the axis.

Inputs (`inputs`): one mesh. The mesh that the tool takes: a mesh of the model before, made by a tool, of a file or of a script.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `axis` (axis) | axis: `x`, `y` or `z` | yes | The axis normal to the plane of the mirror. Default `x`. |
| `value` (value) | number | yes | The coordinate of the plane on the axis. Default `0`. |

#### Fill between (`tool: "fill_between"`)

Fill the cells between two meshes of the same cells and points (fem.mesh.fill_between): quads between two lines in a plane, hexahedrons between two quad meshes in space, with n points from the first mesh to the second.

Inputs (`inputs`): 2 meshes. The two meshes of the model before, from the first to the second, of the same cell type and number of points, e.g. two lines embedded in a plane.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `n` (n) | integer ≥ 2 | yes | The number of points from the first mesh to the second (at least 2). Default `11`. |

#### Extrude (`tool: "extrude"`)

Extrude a mesh along a path (mesh.extrude): a line to quads, quads to hexahedrons. The section is moved along the path by rotation-minimizing frames, so it does not twist; with an end section, it is interpolated linearly along the arc length of the path.

Inputs (`inputs`): 2 or 3 meshes. The meshes of the model before, in this order: the section (a line or a quad mesh at the start of the path), the path (a line mesh, its cells in order along the path) and, optionally, an end section of the same cells and points as the section.

No parameters.

#### Triangulate (`tool: "triangulate"`)

Triangulate a mesh (mesh.triangulate): quads to triangles, hexahedrons to tetrahedrons. The cells fit to each other (the conforming mode of FElupe), so the mesh stays connected.

Inputs (`inputs`): one mesh. The mesh that the tool takes: a mesh of the model before, made by a tool, of a file or of a script.

No parameters.

#### Subdivide (`tool: "subdivide"`)

Subdivide a mesh (mesh.subdivide): every cell into 4 (quads and triangles) or 8 (hexahedrons and tetrahedrons) of the same cell type, by adding points at the middle of the edges, the faces and the volumes. The mesh is refined, its shape is the same.

Inputs (`inputs`): one mesh. The mesh that the tool takes: a mesh of the model before, made by a tool, of a file or of a script.

No parameters.

#### Convert (`tool: "convert"`)

Convert a mesh into quadratic cells (mesh.convert): points at the middle of the edges, tetrahedrons to tetra10, hexahedrons to hexahedron20, quads to quad8 and triangles to triangle6; with midfaces also at the middle of the faces and of the volume, hexahedrons to hexahedron27 and quads to quad9. The shape and the cells are the same, so are their cell tags. Kept for the projects that have it: the ribbon offers Convert cells instead (#661).

Inputs (`inputs`): one mesh. The mesh that the tool takes: a mesh of the model before, made by a tool, of a file or of a script.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `midfaces` (midfaces) | boolean |  | Points also at the middle of the faces and of the volume: hexahedron27 and quad9 instead of hexahedron20 and quad8. Tetrahedrons and triangles have none. |

#### Convert cells (`tool: "convert_cells"`)

Convert the cells of a mesh into another cell type of the same shape (#661): it adds the points at the middle of the edges, of the faces and of the volume, or trims them (keeps the corners, or the corners and the middle of the edges, and drops the points no cell has any more). quad, quad8 and quad9, hexahedron, hexahedron20 and hexahedron27 convert into each other, triangle into triangle6 and tetra into tetra10, and back. The cells and their order are the same, so are their cell tags.

Inputs (`inputs`): one mesh. The mesh that the tool takes: a mesh of the model before, made by a tool, of a file or of a script. Its cell type is the cell type to convert from.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `cell_type` (cell_type) | `quad`, `quad8`, `quad9`, `triangle`, `triangle6`, `hexahedron`, `hexahedron20`, `hexahedron27`, `tetra` or `tetra10` | yes | The cell type to convert to, one of those that the cell type of the mesh converts to: quad, quad8 and quad9, hexahedron, hexahedron20 and hexahedron27 into each other, triangle into triangle6, tetra into tetra10, and back. |

#### Add runouts (`tool: "add_runouts"`)

Add runouts to a mesh (mesh.add_runouts), e.g. the concave free surfaces of a rubber body between metal parts: the points move perpendicular to the axis by a relative amount, most at the centerpoint.

Inputs (`inputs`): one mesh. The mesh that the tool takes: a mesh of the model before, made by a tool, of a file or of a script.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `values` (values) | list of 1 to 2 numbers | yes | The relative amount of the runouts, one per coordinate perpendicular to the axis (one of 2D points, two of 3D points). Default `[0.1]`. |
| `axis` (axis) | axis: `x`, `y` or `z` | yes | The axis of the runouts. Default `x`. |
| `centerpoint` (centerpoint) | list of 2 to 3 numbers |  | The center of the runouts, one coordinate per dimension of the points (default: the origin). |
| `exponent` (exponent) | number > 0 |  | The shape of the runouts: the higher, the steeper the transition (default 5). |
| `normalize` (normalize) | boolean |  | Keep the shape of the ends, the runouts become indents. |

#### Stack (`tool: "stack"`)

Stack several meshes of the same cells and points into one (fem.MeshContainer(meshes, merge=True, decimals).stack()): the points of all meshes, with the points at the same place merged, and the cells of all meshes, e.g. a profile of several rectangles that is revolved at once.

Inputs (`inputs`): 2 or more meshes, each once. The meshes that the tool stacks: two or more meshes of the model before, of the same cell type and dimension of the points.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `decimals` (decimals) | integer ≥ 0, ≤ 15 | yes | Points whose coordinates agree to this number of decimals are merged (default 10), so meshes of different tools merge despite round-off errors. Default `10`. |

### `mesh.merge`

Merge points of the sections whose coordinates agree to the given number of decimals (fem.field.merge(..., decimals)). Without this command, only identical points are merged. Merged points take the rounded coordinates.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `decimals` | integer ≥ 0, ≤ 15 | yes | Number of decimals of the point coordinates compared for merging, e.g. 6. |

### `cellset.from_tag`

Cell set of all cells of a mesh with the given tag value: of a mesh imported with a tag, or of a mesh made by tools of such meshes, which keep their tags.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `mesh` | name of a mesh | yes |  |
| `value` | integer | yes | Value of the tag of the cells, e.g. 1. |
| `color` | string |  | An own color of a mesh, a cell set or a section in the viewport (Color by: Meshes, Cell sets or Sections) and its legend, as #rrggbb, e.g. #7f8c8d; without it, the color of its position among the objects of its kind in the model. A property of the model, not of the script: the generated script is the same. |

### `cellset.from_file`

Cell set of all cells of a mesh.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `mesh` | name of a mesh | yes |  |
| `color` | string |  | An own color of a mesh, a cell set or a section in the viewport (Color by: Meshes, Cell sets or Sections) and its legend, as #rrggbb, e.g. #7f8c8d; without it, the color of its position among the objects of its kind in the model. A property of the model, not of the script: the generated script is the same. |

### `material.add`

Add a material to the material library. Every model is a definition below (the material registry): its label, the FElupe class or tensortrax function, and its parameters with label, description, bounds and default.

Every variant has a `name`, the name of the object.

#### Linear elastic (small strain) (`model: "LinearElasticSmallStrain"`)

Linear-elastic material for small strains and small rotations (fem.LinearElastic): the stress of the symmetric part of the displacement gradient. Not for large rotations or large strains.

FElupe: `fem.LinearElastic`

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `E` (E) | number > 0 | yes | Young's modulus. Default `1`. |
| `nu` (ν) | number ≥ -1, < 0.5 | yes | Poisson's ratio. Default `0.3`. |

#### Linear elastic (large strain) (`model: "LinearElasticLargeStrain"`)

Linear-elastic material formulated for large deformations (fem.LinearElasticLargeStrain).

FElupe: `fem.LinearElasticLargeStrain`

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `E` (E) | number > 0 | yes | Young's modulus. Default `1`. |
| `nu` (ν) | number ≥ -1, < 0.5 | yes | Poisson's ratio. Default `0.3`. |

#### Neo-Hooke (`model: "NeoHooke"`)

Isotropic hyperelastic Neo-Hookean material (fem.NeoHooke). Without a bulk modulus it needs the u-p-J formulation.

FElupe: `fem.NeoHooke`

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `mu` (μ) | number > 0 | yes | Shear modulus. Default `1`. |
| `bulk` (K) | number > 0 |  | Bulk modulus. Without it, the material is incompressible and needs the u-p-J formulation. |

Optional: the Mullins effect (`mullins`), see [The Mullins effect](#the-mullins-effect).

#### Neo-Hooke (compressible) (`model: "NeoHookeCompressible"`)

Compressible isotropic hyperelastic Neo-Hookean material (fem.NeoHookeCompressible).

FElupe: `fem.NeoHookeCompressible`

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `mu` (μ) | number > 0 | yes | Shear modulus. Default `1`. |
| `lmbda` (λ) | number ≥ 0 | yes | First Lamé parameter. Default `2`. |

#### Mooney-Rivlin (`model: "MooneyRivlin"`)

Isotropic hyperelastic Mooney-Rivlin material (fem.Hyperelastic with fem.mooney_rivlin). The shear modulus is 2 (C10 + C01). Without a bulk modulus it needs the u-p-J formulation.

FElupe: `fem.mooney_rivlin`

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `C10` (C₁₀) | number > 0 | yes | Material parameter of the first invariant. Default `0.4`. |
| `C01` (C₀₁) | number | yes | Material parameter of the second invariant. Default `0.1`. |
| `bulk` (K) | number > 0 |  | Bulk modulus. Without it, the material is incompressible and needs the u-p-J formulation. |

Optional: the Mullins effect (`mullins`), see [The Mullins effect](#the-mullins-effect).

#### Yeoh (`model: "Yeoh"`)

Isotropic hyperelastic Yeoh material (fem.Hyperelastic with fem.yeoh): a cubic polynomial of the first invariant. The shear modulus is 2 C10. Without a bulk modulus it needs the u-p-J formulation.

FElupe: `fem.yeoh`

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `C10` (C₁₀) | number > 0 | yes | Material parameter of the linear term of the first invariant. Default `0.5`. |
| `C20` (C₂₀) | number | yes | Material parameter of the quadratic term of the first invariant. Default `-0.1`. |
| `C30` (C₃₀) | number | yes | Material parameter of the cubic term of the first invariant. Default `0.02`. |
| `bulk` (K) | number > 0 |  | Bulk modulus. Without it, the material is incompressible and needs the u-p-J formulation. |

Optional: the Mullins effect (`mullins`), see [The Mullins effect](#the-mullins-effect).

#### Third-order deformation (`model: "ThirdOrderDeformation"`)

Isotropic hyperelastic third-order deformation material (fem.Hyperelastic with fem.third_order_deformation): terms of the first and second invariant up to the third order. The shear modulus is 2 (C10 + C01). Without a bulk modulus it needs the u-p-J formulation.

FElupe: `fem.third_order_deformation`

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `C10` (C₁₀) | number > 0 | yes | Material parameter of the linear term of the first invariant. Default `0.5`. |
| `C01` (C₀₁) | number | yes | Material parameter of the linear term of the second invariant. Default `0.1`. |
| `C11` (C₁₁) | number | yes | Material parameter of the mixed term of the first and second invariant. Default `0.01`. |
| `C20` (C₂₀) | number | yes | Material parameter of the quadratic term of the first invariant. Default `-0.1`. |
| `C30` (C₃₀) | number | yes | Material parameter of the cubic term of the first invariant. Default `0.02`. |
| `bulk` (K) | number > 0 |  | Bulk modulus. Without it, the material is incompressible and needs the u-p-J formulation. |

Optional: the Mullins effect (`mullins`), see [The Mullins effect](#the-mullins-effect).

#### Ogden (`model: "Ogden"`)

Isotropic hyperelastic Ogden material (fem.Hyperelastic with fem.ogden): up to three terms of the principal stretches, each with a modulus μi and an exponent αi. The shear modulus is the sum of the moduli. Without a bulk modulus it needs the u-p-J formulation.

FElupe: `fem.ogden`

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `mu` (μᵢ) | list of 1 to 3 numbers | yes | Moduli of the terms, one to three, as many as exponents. Default `[1.0, 0.2]`. |
| `alpha` (αᵢ) | list of 1 to 3 numbers ≠ 0 | yes | Stretch exponents of the terms, one per modulus, not zero. Default `[1.7, -1.5]`. |
| `bulk` (K) | number > 0 |  | Bulk modulus. Without it, the material is incompressible and needs the u-p-J formulation. |

Optional: the Mullins effect (`mullins`), see [The Mullins effect](#the-mullins-effect).

#### Arruda-Boyce (`model: "ArrudaBoyce"`)

Isotropic hyperelastic Arruda-Boyce material, the eight-chain model (fem.Hyperelastic with fem.arruda_boyce). The chains lock at the limiting stretch. Without a bulk modulus it needs the u-p-J formulation.

FElupe: `fem.arruda_boyce`

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `C1` (C₁) | number > 0 | yes | Shear modulus of the chain network (the initial shear modulus for a large limiting stretch). Default `1.0`. |
| `limit` (λₘ) | number > 1 | yes | Limiting stretch at which the chains are locked. Default `3.2`. |
| `bulk` (K) | number > 0 |  | Bulk modulus. Without it, the material is incompressible and needs the u-p-J formulation. |

Optional: the Mullins effect (`mullins`), see [The Mullins effect](#the-mullins-effect).

#### Extended tube (`model: "ExtendedTube"`)

Isotropic hyperelastic extended tube material of Kaliske and Heinrich (fem.Hyperelastic with fem.extended_tube): a cross-link and a tube constraint contribution. The shear modulus is Gc + Ge. Without a bulk modulus it needs the u-p-J formulation.

FElupe: `fem.extended_tube`

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `Gc` (Gc) | number ≥ 0 | yes | Cross-link modulus. Default `0.1867`. |
| `delta` (δ) | number ≥ 0 | yes | Finite extensibility of the chains. Default `0.09693`. |
| `Ge` (Ge) | number ≥ 0 | yes | Constraint (tube) modulus. Default `0.2169`. |
| `beta` (β) | number > 0, ≤ 1 | yes | Exponent of the tube constraint. Default `0.2`. |
| `bulk` (K) | number > 0 |  | Bulk modulus. Without it, the material is incompressible and needs the u-p-J formulation. |

#### Finite strain viscoelastic (`model: "FiniteStrainViscoelastic"`)

Isotropic finite strain viscoelastic material of Shutov et al. (fem.Hyperelastic with fem.finite_strain_viscoelastic): a Maxwell element of a Neo-Hookean spring and a dashpot, with the inelastic right Cauchy-Green tensor as state variables. It is time-dependent: the time increments come from the durations of the steps (#683). Without a bulk modulus it needs the u-p-J formulation.

FElupe: `fem.finite_strain_viscoelastic`

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `mu` (μ) | number > 0 | yes | Shear modulus of the spring. Default `1.0`. |
| `eta` (η) | number > 0 | yes | Viscosity of the dashpot; η/μ is the relaxation time. Default `1.0`. |
| `bulk` (K) | number > 0 |  | Bulk modulus. Without it, the material is incompressible and needs the u-p-J formulation. |

#### Linear elastic viscoelastic (Prony series) (`model: "LinearElasticViscoelastic"`)

Linear-elastic viscoelastic material in terms of a strain (fem.MaterialStrain with fem.linear_elastic_viscoelastic) in a framework: a long-term linear-elastic part of E and ν and a Prony series of deviatoric viscoelastic terms, each a Maxwell element of a shear modulus Gi and a time constant τi. Its state variables are the viscoelastic stresses of the terms. It is time-dependent: the time increments come from the durations of the steps (#683). It needs the displacement formulation u, or the three-field variation u-p-J-three-field.

FElupe: `fem.MaterialStrain` of `fem.linear_elastic_viscoelastic`, state variables `(({terms}, 3, 3),)`

Framework (`framework`): `small-strain`, `total-lagrange`, `co-rotational`, `seth-hill`, default `small-strain`.

Strain exponent (`strain_exponent`): The strain exponent m of the Seth-Hill strain (only, and required, with the framework seth-hill): 0 for the logarithmic (Hencky) strain, 1 for the Biot strain (like co-rotational), 2 for the Green-Lagrange strain (like total-lagrange), -2 for the Euler-Almansi strain.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `E` (E) | number > 0 | yes | Long-term Young's modulus (converted with ν into the Lamé constants λ and μ). Default `2.5`. |
| `nu` (ν) | number ≥ -1, < 0.5 | yes | Long-term Poisson's ratio. Default `0.25`. |
| `G` (Gᵢ) | list of 1 to 10 numbers | yes | Shear moduli of the viscoelastic terms (Prony series), as many as time constants. Default `[3.0, 2.0]`. |
| `tau` (τᵢ) | list of 1 to 10 numbers | yes | Time constants of the viscoelastic terms (relaxation times), one per shear modulus. Default `[10.0, 100.0]`. |

#### MORPH (`model: "Morph"`)

MORPH model of Besdo and Ihlemann (2003) for the Mullins effect and the quasi-static hysteresis of filled rubber (fem.constitution.tensortrax.Material of fem.morph): a material of the second Piola-Kirchhoff stress, whose tangent tensortrax differentiates. Its 13 state variables are the largest Tresca invariant of the load history, the right Cauchy-Green tensor and the additional stress of the last substep. The tangent becomes unsymmetric while they evolve, and FElupe has observed it to be unstable for medium to highly distorted states of deformation. Without a bulk modulus it needs the u-p-J formulation.

FElupe: `fem.constitution.tensortrax.Material` of `fem.morph` with `p=[p1, p2, p3, p4, p5, p6, p7, p8]`, `nstatevars=13`

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `p1` (p₁) | number | yes | α at large strains: α = p₁ + p₂ f(p₃ Ĉ_T^S) with f(x) = 1/√(1 + x²) and the largest Tresca invariant Ĉ_T^S of the isochoric right Cauchy-Green tensor of the load history. Default `0.039`. |
| `p2` (p₂) | number | yes | Part of α that softens with Ĉ_T^S (the Mullins effect). Default `0.371`. |
| `p3` (p₃) | number | yes | Factor of Ĉ_T^S in the softening of α and β. Default `0.174`. |
| `p4` (p₄) | number | yes | β = p₄ f(p₃ Ĉ_T^S): how fast the additional stress follows the limiting stress. Default `2.41`. |
| `p5` (p₅) | number | yes | γ = p₅ Ĉ_T^S (1 - f(Ĉ_T^S / p₆)): the magnitude of the limiting stress, of the hysteresis. Default `0.0094`. |
| `p6` (p₆) | number ≠ 0 | yes | Ĉ_T^S at which γ grows linearly, not zero. Default `6.84`. |
| `p7` (p₇) | number | yes | Exponent of the limiting stress in the direction of the rate of deformation. Default `5.65`. |
| `p8` (p₈) | number | yes | Linear part of the limiting stress in the direction of the rate of deformation. Default `0.244`. |
| `bulk` (K) | number > 0 |  | Bulk modulus. Without it, the material is incompressible and needs the u-p-J formulation. |

#### Linear elastic (`model: "LinearElastic"`)

Linear-elastic material in terms of a strain (fem.MaterialStrain with fem.linear_elastic) in a framework: small strain or Total Lagrange. It needs the displacement formulation u, or the three-field variation u-p-J-three-field.

FElupe: `fem.MaterialStrain` of `fem.linear_elastic`

Framework (`framework`): `small-strain`, `total-lagrange`, `co-rotational`, `seth-hill`, default `small-strain`.

Strain exponent (`strain_exponent`): The strain exponent m of the Seth-Hill strain (only, and required, with the framework seth-hill): 0 for the logarithmic (Hencky) strain, 1 for the Biot strain (like co-rotational), 2 for the Green-Lagrange strain (like total-lagrange), -2 for the Euler-Almansi strain.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `E` (E) | number > 0 | yes | Young's modulus (converted with ν into the Lamé constants λ and μ). Default `210000`. |
| `nu` (ν) | number ≥ -1, < 0.5 | yes | Poisson's ratio. Default `0.3`. |

#### Elastic-plastic, isotropic hardening (`model: "LinearElasticPlasticIsotropicHardening"`)

Linear-elastic-plastic material with linear isotropic hardening (fem.MaterialStrain with fem.linear_elastic_plastic_isotropic_hardening, the return mapping algorithm of von Mises plasticity) in a framework: small strain or Total Lagrange. Its state variables are the equivalent plastic strain and the plastic strain tensor. It needs the displacement formulation u, or the three-field variation u-p-J-three-field.

FElupe: `fem.MaterialStrain` of `fem.linear_elastic_plastic_isotropic_hardening`, state variables `(1, (3, 3))`

Framework (`framework`): `small-strain`, `total-lagrange`, `co-rotational`, `seth-hill`, default `small-strain`.

Strain exponent (`strain_exponent`): The strain exponent m of the Seth-Hill strain (only, and required, with the framework seth-hill): 0 for the logarithmic (Hencky) strain, 1 for the Biot strain (like co-rotational), 2 for the Green-Lagrange strain (like total-lagrange), -2 for the Euler-Almansi strain.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `E` (E) | number > 0 | yes | Young's modulus (converted with ν into the Lamé constants λ and μ). Default `210000`. |
| `nu` (ν) | number ≥ -1, < 0.5 | yes | Poisson's ratio. Default `0.3`. |
| `sigma_y` (σy) | number > 0 | yes | Initial yield stress (uniaxial). Default `250`. |
| `K` (K) | number ≥ 0 | yes | Isotropic hardening modulus: the yield stress grows by K times the equivalent plastic strain. Default `1000`. |

#### The Mullins effect

The Mullins effect of Ogden and Roxburgh (fem.OgdenRoxburgh): the material is softer after it was loaded, when it is unloaded and loaded again up to the largest strain energy density of its load history, and stiff again above it. The stress is scaled by a softening of the strain energy density and of its maximum, a state variable of every quadrature point; the bulk modulus is not softened.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `r` (r) | number > 1 | yes | Reciprocal of the largest softening: with r = 3, the stiffness is softened to 1 - 1/3 = 2/3 at most. Default `3`. |
| `m` (m) | number > 0 | yes | Initial softening modulus, a strain energy density: the smaller, the faster the material softens below the maximum of its load history. Default `1`. |
| `beta` (β) | number ≥ 0 | yes | The part of the softening modulus that grows with the maximum strain energy density of the load history (m + β ψmax). Default `0.1`. |

### `material.script`

A user-defined material of a Python file next to the project (ADR 0025), like a mesh script. Every kind of user-defined material is a definition below, with its label and what the file makes.

Every variant has a `name`, the name of the object.

#### Constitutive model (Python) (`kind: "constitutive"`)

A ready constitutive model of a Python file: the file makes a variable umat with the methods gradient and hessian of FElupe, e.g. fem.NeoHooke(mu=mu, bulk=bulk), fem.Hyperelastic(...) & fem.Volumetric(...), a fem.Material of functions of its own or an object of a class of its own.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |

#### Strain energy function (Python) (`kind: "hyperelastic"`)

A strain energy density function of a Python file, e.g. def strain_energy(C, mu): a function of the right Cauchy-Green deformation tensor C, whose derivatives tensortrax computes like those of the hyperelastic models of the registry. The material is fem.Hyperelastic of the function with the values of its other arguments. Without a bulk modulus, the function is the isochoric part of the strain energy (of the unimodular det(C)^(-1/3) C) and the material needs the u-p-J formulation. A function with state variables takes them as its second argument statevars and returns the strain energy and their new values.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `kind` | `hyperelastic` | yes |  |
| `file` | string | yes | File name of the script, e.g. material.py. It defines the function. |
| `function` | string |  | The name of the strain energy function of the file (default: strain_energy). Default `strain_energy`. |
| `arguments` | object: name → number (or an expression) |  | The values of the arguments of the function after C (and statevars) by their names, numbers or expressions of the parameters of the model. An argument with a default value in the function may be left out. |
| `bulk` | number > 0 (or an expression) |  | Bulk modulus. Without it, the material is incompressible and needs the u-p-J formulation. |
| `mullins` | object |  | The Mullins effect of Ogden and Roxburgh (fem.OgdenRoxburgh): the material is softer after it was loaded, when it is unloaded and loaded again up to the largest strain energy density of its load history, and stiff again above it. The stress is scaled by a softening of the strain energy density and of its maximum, a state variable of every quadrature point; the bulk modulus is not softened. |
| `mullins.r` | number > 1 (or an expression) | yes | Reciprocal of the largest softening: with r = 3, the stiffness is softened to 1 - 1/3 = 2/3 at most. Default `3`. |
| `mullins.m` | number > 0 (or an expression) | yes | Initial softening modulus, a strain energy density: the smaller, the faster the material softens below the maximum of its load history. Default `1`. |
| `mullins.beta` | number ≥ 0 (or an expression) | yes | The part of the softening modulus that grows with the maximum strain energy density of the load history (m + β ψmax). Default `0.1`. |
| `nstatevars` | integer ≥ 1 |  | The number of the state variables of a function with the argument statevars. |

#### Strain-based function (Python) (`kind: "strain"`)

A strain-based function of a Python file, e.g. def material(dε, εn, σn, ζn, E, nu, **kwargs): a function of the increment of the strain dε, the strain εn, the stress σn and the state variables ζn of the last state, which returns the tangent dσdε (if its keyword argument tangent is true), the new stress σ and the new state variables ζ, like the strain-based models of the registry. The material is fem.MaterialStrain of the function in a framework, with the values of its other arguments. It has a volumetric part, so it needs the displacement formulation u, or the three-field variation u-p-J-three-field.

Framework (`framework`): `small-strain`, `total-lagrange`, `co-rotational`, `seth-hill`, default `small-strain`.

Strain exponent (`strain_exponent`): The strain exponent m of the Seth-Hill strain (only, and required, with the framework seth-hill): 0 for the logarithmic (Hencky) strain, 1 for the Biot strain (like co-rotational), 2 for the Green-Lagrange strain (like total-lagrange), -2 for the Euler-Almansi strain.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `kind` | `strain` | yes |  |
| `file` | string | yes | File name of the script, e.g. steel.py. It defines the function. |
| `function` | string |  | The name of the strain-based function of the file (default: material). Default `material`. |
| `arguments` | object: name → number (or an expression) |  | The values of the arguments of the function after dε, εn, σn and ζn by their names, numbers or expressions of the parameters of the model, e.g. E and nu of the template. An argument with a default value in the function may be left out. |
| `statevars` | list of shapes, an integer ≥ 0 or a list of integers ≥ 1 each (at least 1) |  | The shapes of the state variables of the function, like statevars of fem.MaterialStrain: per state variable its number of values, or the lengths of the axes of an array, e.g. [1, [3, 3]] for the equivalent plastic strain and the plastic strain tensor. The function gets them as the list ζn and returns their new values as the list ζ. Without them, the function has none. |
| `framework` | `small-strain`, `total-lagrange`, `co-rotational` or `seth-hill` |  | The framework of the strain and the stress of the material (fem.MaterialStrain): small-strain (the symmetric part of the displacement gradient and the Cauchy stress), total-lagrange (the Green-Lagrange strain and the second Piola-Kirchhoff stress, for large rotations with small strains), co-rotational (the Biot strain of the right stretch tensor and the Biot stress) or seth-hill (a Seth-Hill strain with the strain_exponent m, e.g. 0 for the logarithmic Hencky strain). The frameworks of large deformations have exact tangents. Default `small-strain`. |
| `strain_exponent` | number (or an expression) | if `framework` is `seth-hill` | The strain exponent m of the Seth-Hill strain (only, and required, with the framework seth-hill): 0 for the logarithmic (Hencky) strain, 1 for the Biot strain (like co-rotational), 2 for the Green-Lagrange strain (like total-lagrange), -2 for the Euler-Almansi strain. Default `0`. |

### `measurement.import`

A measurement of a CSV file next to the project, like a mesh file (ADR 0029): the stretches and the normal forces per undeformed area of a load case of a test, read from two columns of the file and converted, e.g. from a displacement with the gauge length and from a force with the cross section. The chart of the curves of a material shows it, and a fit of the parameters of a material takes it.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `file` | string | yes | File name of the measurement, a CSV file of the test, e.g. tension.csv. |
| `load_case` | `ux`, `ps` or `bx` | yes | The load case of the test, like the arguments of plot() and optimize() of FElupe: ux (uniaxial tension or compression), ps (planar shear) or bx (equi-biaxial tension). |
| `x_column` | integer ≥ 1 | yes | The column of the horizontal axis (the stretch, the strain or the displacement), the first column is 1. Default `1`. |
| `x_quantity` | `stretch`, `strain`, `strain_percent` or `displacement` | yes | The quantity of the column of the horizontal axis: the stretch l/L, the strain (l - L)/L, the strain in % or the displacement l - L with the gauge length L. Default `stretch`. |
| `gauge_length` | number > 0 (or an expression) | if `x_quantity` is `displacement` | The gauge length L of a displacement, the undeformed length of the measured part of the specimen. |
| `y_column` | integer ≥ 1 | yes | The column of the vertical axis (the stress or the force), the first column is 1. Default `2`. |
| `y_quantity` | `stress` or `force` | yes | The quantity of the column of the vertical axis: the normal force per undeformed area N/A (nominal stress), or the force N with the undeformed cross section A. Default `stress`. |
| `area` | number > 0 (or an expression) | if `y_quantity` is `force` | The undeformed cross section A of a force, e.g. width times thickness of a strip. |
| `factor` | number > 0 (or an expression) |  | Factor of the values of the vertical axis, e.g. 1000 for a force in kN of a model in N. Default `1`. |
| `delimiter` | `comma`, `semicolon`, `tab` or `space` |  | The delimiter of the columns: comma, semicolon, tab or spaces (detected by default). |
| `decimal` | `point` or `comma` |  | The decimal separator: point or comma (detected by default). |
| `skip_rows` | integer ≥ 0 |  | The number of rows before the data, e.g. of a header (detected by default: the rows before the first row of numbers). |

### `section.add`

Assign a material and a formulation to a cell set. Each section becomes a solid body. Every formulation is a definition below (the formulation registry, ADR 0024): its label, the solid body and the fields of FElupe, the cell types and the material that it takes, and its properties.

Every variant has a `name`, the name of the object.

#### Displacement (u) (`formulation: "u"`)

The displacement formulation u: a field of the displacements only (fem.SolidBody). The material has a volumetric part of its own: its bulk modulus, or a compressible or a strain-based model.

FElupe: the solid body `fem.SolidBody` of the fields `u`, all cell types. The material has a volumetric part of its own. When to use it: for a material with a volumetric part of its own: its bulk modulus, or a compressible or a strain-based model.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `cellset` | name of a cell set | yes |  |
| `material` | name of a material | yes |  |
| `color` | string |  | An own color of a mesh, a cell set or a section in the viewport (Color by: Meshes, Cell sets or Sections) and its legend, as #rrggbb, e.g. #7f8c8d; without it, the color of its position among the objects of its kind in the model. A property of the model, not of the script: the generated script is the same. |

#### Nearly incompressible ▸ Automatic (`formulation: "u-p-J"`)

The nearly incompressible formulation u-p-J of the displacements, the pressure and the volume ratio, for a material without a volumetric part: the section adds it with its bulk modulus. It chooses its way by the cell type when the script runs: linear hexahedrons and quads condense the pressure and the volume ratio of every cell (fem.SolidBodyNearlyIncompressible, like u-p-J-condensed); the other cells have mixed fields (fem.FieldsMixed with fem.NearlyIncompressible, like u-p-J-mixed), linear tetrahedra and triangles with a bubble point (MINI).

FElupe: the solid body `nearly_incompressible` of the fields `automatic`, all cell types. The material is the isochoric part of a strain energy: the section adds the volumetric part. When to use it: condensed per cell of linear hexahedrons and quads, else mixed fields; for a material without a bulk modulus.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `cellset` | name of a cell set | yes |  |
| `material` | name of a material | yes |  |
| `bulk` | number > 0 (or an expression) | yes | Bulk modulus of the nearly incompressible formulation. |
| `volumetric` | `volume-ratio`, `stretch` or `log` |  | The volumetric part U(J) of the strain energy with the bulk modulus K (fem.NearlyIncompressible): volume-ratio K/2 (J - 1)², stretch 9K/2 (J^(1/3) - 1)² or log K/2 ln(J)². Default `volume-ratio`. |
| `color` | string |  | An own color of a mesh, a cell set or a section in the viewport (Color by: Meshes, Cell sets or Sections) and its legend, as #rrggbb, e.g. #7f8c8d; without it, the color of its position among the objects of its kind in the model. A property of the model, not of the script: the generated script is the same. |

#### Nearly incompressible ▸ Condensed per cell (`formulation: "u-p-J-condensed"`)

Nearly incompressible, condensed per cell (u-p-J-condensed): a field of the displacements only, whose solid body condenses the constant pressure and volume ratio of every cell (fem.SolidBodyNearlyIncompressible, Q1/P0 of linear and Q2/P0 of quadratic cells). It takes hexahedrons and quads, linear or quadratic, and a material without a volumetric part: the section adds it with its bulk modulus.

FElupe: the solid body `fem.SolidBodyNearlyIncompressible` of the fields `condensed`, the cell types `hexahedron`, `hexahedron20`, `hexahedron27`, `quad`, `quad8` or `quad9`. The material is the isochoric part of a strain energy: the section adds the volumetric part. When to use it: hexahedrons and quads only, also quadratic (Q2/P0); no unknowns of p and J in the system.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `cellset` | name of a cell set | yes |  |
| `material` | name of a material | yes |  |
| `bulk` | number > 0 (or an expression) | yes | Bulk modulus of the nearly incompressible formulation. |
| `volumetric` | `volume-ratio`, `stretch` or `log` |  | The volumetric part U(J) of the strain energy with the bulk modulus K (fem.NearlyIncompressible): volume-ratio K/2 (J - 1)², stretch 9K/2 (J^(1/3) - 1)² or log K/2 ln(J)². Default `volume-ratio`. |
| `color` | string |  | An own color of a mesh, a cell set or a section in the viewport (Color by: Meshes, Cell sets or Sections) and its legend, as #rrggbb, e.g. #7f8c8d; without it, the color of its position among the objects of its kind in the model. A property of the model, not of the script: the generated script is the same. |

#### Nearly incompressible ▸ Mixed fields (`formulation: "u-p-J-mixed"`)

Nearly incompressible on mixed fields (u-p-J-mixed): the displacements, the pressure and the volume ratio are fields of their own (fem.FieldsMixed with fem.NearlyIncompressible), of every cell type: linear tetrahedra and triangles with a bubble point (MINI), and a constant pressure and volume ratio per cell of linear hexahedrons and quads. It takes a material without a volumetric part: the section adds it with its bulk modulus.

FElupe: the solid body `fem.NearlyIncompressible` of the fields `mixed`, all cell types. The material is the isochoric part of a strain energy: the section adds the volumetric part. When to use it: every cell type; the pressure and the volume ratio are unknowns of the system.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `cellset` | name of a cell set | yes |  |
| `material` | name of a material | yes |  |
| `bulk` | number > 0 (or an expression) | yes | Bulk modulus of the nearly incompressible formulation. |
| `volumetric` | `volume-ratio`, `stretch` or `log` |  | The volumetric part U(J) of the strain energy with the bulk modulus K (fem.NearlyIncompressible): volume-ratio K/2 (J - 1)², stretch 9K/2 (J^(1/3) - 1)² or log K/2 ln(J)². Default `volume-ratio`. |
| `color` | string |  | An own color of a mesh, a cell set or a section in the viewport (Color by: Meshes, Cell sets or Sections) and its legend, as #rrggbb, e.g. #7f8c8d; without it, the color of its position among the objects of its kind in the model. A property of the model, not of the script: the generated script is the same. |

#### Nearly incompressible ▸ Three-field variation (`formulation: "u-p-J-three-field"`)

The three-field variation (u-p-J-three-field) of the displacements, the pressure and the volume ratio on mixed fields (fem.FieldsMixed with fem.ThreeFieldVariation), of every cell type like u-p-J-mixed. It takes any material with a volumetric part of its own: its bulk modulus, or a compressible or a strain-based model, also with state variables. The section has no bulk modulus. The slowest way of u-p-J.

FElupe: the solid body `fem.ThreeFieldVariation` of the fields `mixed`, all cell types. The material has a volumetric part of its own. When to use it: any material with a volumetric part, also compressible or strain-based; the slowest.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `cellset` | name of a cell set | yes |  |
| `material` | name of a material | yes |  |
| `color` | string |  | An own color of a mesh, a cell set or a section in the viewport (Color by: Meshes, Cell sets or Sections) and its legend, as #rrggbb, e.g. #7f8c8d; without it, the color of its position among the objects of its kind in the model. A property of the model, not of the script: the generated script is the same. |

#### Third medium ▸ Isochoric part only (third medium) (`formulation: "u-isochoric"`)

The displacement formulation u-isochoric: a field of the displacements only (fem.SolidBody), with a material without a bulk modulus whose strain energy has no volumetric part, e.g. air as a third medium between the parts of a model that come into contact.

FElupe: the solid body `fem.SolidBody` of the fields `u`, all cell types. The material has no volumetric part, and the section adds none. When to use it: for a material without a bulk modulus whose volume changes freely, e.g. air as a third medium.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `cellset` | name of a cell set | yes |  |
| `material` | name of a material | yes |  |
| `color` | string |  | An own color of a mesh, a cell set or a section in the viewport (Color by: Meshes, Cell sets or Sections) and its legend, as #rrggbb, e.g. #7f8c8d; without it, the color of its position among the objects of its kind in the model. A property of the model, not of the script: the generated script is the same. |

#### Third medium ▸ Mixed field θ (third medium) (`formulation: "u-theta"`)

The mixed formulation u-θ of a stabilized third medium contact (fem.ThirdMediumContactMixed): a field of the displacements and a tensor-valued field θ with nine components which approximates the displacement gradient, for a material with a volumetric part of its own, e.g. fem.NeoHooke with a bulk modulus. The strain energy density of the material is scaled by gamma, the penalty p_r enforces θ = F - 1 and alpha_r regularizes the gradient of θ. The third medium fills the gap between the parts of a model and transfers the forces when they come into contact, without a contact search (M. Vorwerk, J. Schröder and P. Wriggers, A mixed finite element formulation for stabilized third medium contact, CMAME 463, 2027).

FElupe: the solid body `fem.ThirdMediumContactMixed` of the fields `theta`, all cell types. The material has a volumetric part of its own. When to use it: for a material with a bulk modulus as a third medium, stabilized by a mixed field θ of the displacement gradient.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `cellset` | name of a cell set | yes |  |
| `material` | name of a material | yes |  |
| `gamma` | number > 0 (or an expression) | yes | Scaling factor of the strain energy density of the material of the third medium (fem.ThirdMediumContactMixed), e.g. 1e-5. |
| `alpha_r` | number > 0 (or an expression) | yes | Regularization parameter of the gradient of the field θ (fem.ThirdMediumContactMixed), a stress times an area, e.g. 1e-4. |
| `p_r` | number > 0 (or an expression) | yes | Penalty parameter of the constraint θ = F - 1 (fem.ThirdMediumContactMixed), e.g. 1e-2. |
| `color` | string |  | An own color of a mesh, a cell set or a section in the viewport (Color by: Meshes, Cell sets or Sections) and its legend, as #rrggbb, e.g. #7f8c8d; without it, the color of its position among the objects of its kind in the model. A property of the model, not of the script: the generated script is the same. |

### `pointset.add`

Points of the merged mesh selected by a plane, at a bound of the meshes, on a cylinder, on the outer surface, of the cells of a section, by the coordinates of points or by point ids.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `select` | one of the variants below | yes |  |

Variants of `select`:

#### By a plane

Points with the given coordinate, e.g. x == 0.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `select.axis` | axis: `x`, `y` or `z` | yes |  |
| `select.value` | number (or an expression) | yes |  |
| `select.atol` | number > 0 (or an expression) |  | Absolute tolerance (default 1e-8). |

#### At a bound

Points at the smallest or largest coordinate of the meshes of the sections, e.g. z == max (without the control points). They follow a mesh whose size changes.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `select.bound` | `min` or `max` | yes | The smallest (min) or the largest (max) coordinate. |
| `select.axis` | axis: `x`, `y` or `z` | yes |  |
| `select.atol` | number > 0 (or an expression) |  | Absolute tolerance (default 1e-8). |

#### On a cylinder

Points on a cylinder: at the distance radius from the line through the center parallel to the axis, e.g. a sleeve of a bushing.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `select.radius` | number > 0 (or an expression) | yes | The radius of the cylinder. |
| `select.axis` | axis: `x`, `y` or `z` | yes | The direction of the axis of the cylinder. |
| `select.center` | three numbers `[x, y, z]` |  | A point on the axis of the cylinder (default: the origin). |
| `select.atol` | number > 0 (or an expression) |  | Absolute tolerance (default 1e-8). |

#### `surface` (`surface: true`)

The points on the outer surface of the meshes of the sections (without the control points), e.g. the points that may touch a rigid surface: the points of the faces which belong to one cell, of 2D models of the edges.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `select.surface` | `true` | yes |  |

#### By coordinates

The points at the given coordinates, one point each, e.g. picked nodes. A coordinate without a point is an error of the script.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `select.points` | list of shapes, an integer ≥ 0 or a list of integers ≥ 1 each (at least 1) | yes |  |
| `select.atol` | number > 0 (or an expression) |  | Absolute tolerance (default 1e-8). |

#### `section`

The points of the cells of a section, e.g. of a rigid part whose points are all moved by boundaries.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `select.section` | name of a section | yes |  |

#### By ids

Points given by their ids, e.g. picked in the viewer.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `select.ids` | integers ≥ 0 (at least 1, unique) | yes |  |

### `point.add`

A control point that is not a node of the meshes, e.g. the center point of a multi-point constraint. It is a point set of one point: all control points form a mesh of vertices that is merged with the fields of the sections.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `coordinates` | three numbers `[x, y, z]` | yes | The coordinates x, y and z of a point. |

### `rigid.add`

A rigid surface (#219): a reference point with a plane or a cylinder. The reference point is a vertex like the control points and a point set of one point, so boundaries move the surface. With a rotation point, it also rotates about the reference point. Contacts connect points of the model to it.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `coordinates` | three numbers `[x, y, z]` | yes | The reference point: a point of the plane, or of the axis of the cylinder. |
| `shape` | one of the variants below | yes |  |
| `rotation` | name of a point set or control point |  | The rotation point: a control point or a point set of one point, whose values are the rotations of the surface about the reference point in rad (its coordinates are not used). All contacts of the surface take it. |

Variants of `shape`:

#### `normal`

A plane through the reference point.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `shape.normal` | three numbers `[x, y, z]` | yes | The outward normal of the plane, towards the points that touch it. |

#### On a cylinder

A cylinder whose axis goes through the reference point.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `shape.radius` | number > 0 (or an expression) | yes | The radius of the cylinder. |
| `shape.axis` | three numbers `[x, y, z]` | yes | The direction of the axis of the cylinder. |
| `shape.inside` | boolean |  | The points are inside the cylinder (a tube around them), else outside (a roller). |

### `faceset.add`

Faces of the boundary of a section, e.g. for a pressure: on a plane, or the faces with the given centers (picked in the viewport). The script makes a boundary region of the faces and a field of it, linked to the merged field. The faces of linear and quadratic hexahedrons and tetrahedrons, and the edges of quads and triangles (FElupe 12.5, #664), also of the MINI element, linear tetrahedrons and triangles on mixed fields (FElupe 12.6).

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `section` | name of a section | yes | The section whose boundary has the faces. |
| `select` | one of the variants below | yes |  |

Variants of `select`:

#### By a plane

The faces of the boundary on a plane with the given coordinate, e.g. z == 20.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `select.axis` | axis: `x`, `y` or `z` | yes |  |
| `select.value` | number (or an expression) | yes |  |
| `select.atol` | number > 0 (or an expression) |  | Absolute tolerance of the coordinates of the points (default 1e-8). |

#### By centers

The faces of the boundary with the given centers (the mean of the points of a face), e.g. picked faces. A center without a face is an error of the script.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `select.centers` | list of shapes, an integer ≥ 0 or a list of integers ≥ 1 each (at least 1) | yes |  |
| `select.atol` | number > 0 (or an expression) |  | Absolute tolerance of the centers (default 1e-6 of the size of the section). |

### `boundary.add`

Prescribe displacement components of a point set (fem.Boundary).

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `pointset` | name of a point set, control point or rigid surface | yes |  |
| `constrained` | list of axis: `x`, `y` or `z` (at least 1, unique) | yes | Constrained displacement components; all others are free. |
| `value` | number or list of 1 to 3 numbers (or an expression) |  | Prescribed displacement of the constrained components (default 0): one number for all of them, or one number per constrained component in the order x, y, z (e.g. a point set that moves diagonally); a rotation in rad at a rotation point. |

### `loadcase.add`

A load case of FElupe (fem.dof) on the merged field: the boundaries of a standard test. It is referenced like a boundary: a step ramps its moving end faces, a job records the reaction force of its (first) moving end face.

Every variant has a `name`, the name of the object.

#### Uniaxial (`type: "uniaxial"`)

Uniaxial tension or compression along an axis (fem.dof.uniaxial). The end face at the largest coordinate moves.

FElupe: `fem.dof.uniaxial`

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `axis` | axis: `x`, `y` or `z` |  | Direction of the loading (default x). |
| `clamped` | boolean |  | Rigid end faces: no transversal displacements of the moving (and, without symmetry, the opposite) end faces. Default `false`. |
| `symmetry` | boolean |  | Symmetry planes at x = 0, y = 0 and z = 0 (a quarter or an eighth of a model). Without them, the opposite end faces are at the smallest coordinates. Default `true`. |

#### Biaxial (`type: "biaxial"`)

Equi-biaxial tension along two axes (fem.dof.biaxial). The end faces at the largest coordinates move.

FElupe: `fem.dof.biaxial`

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `axis` | axis: `x`, `y` or `z` |  | First direction of the loading (default x). |
| `second` | axis: `x`, `y` or `z` |  | Second direction of the loading (default y). |
| `clamped` | boolean |  | Rigid end faces: no transversal displacements of the moving (and, without symmetry, the opposite) end faces. Default `false`. |
| `symmetry` | boolean |  | Symmetry planes at x = 0, y = 0 and z = 0 (a quarter or an eighth of a model). Without them, the opposite end faces are at the smallest coordinates. Default `true`. |

#### Planar (`type: "planar"`)

Planar (pure shear) tension along an axis with a constant width along a second axis (fem.dof.biaxial without a move of the second axis).

FElupe: `fem.dof.biaxial`

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `axis` | axis: `x`, `y` or `z` |  | Direction of the loading (default x). |
| `second` | axis: `x`, `y` or `z` |  | Direction of the constant width (default y). |
| `clamped` | boolean |  | Rigid end faces: no transversal displacements of the moving (and, without symmetry, the opposite) end faces. Default `false`. |
| `symmetry` | boolean |  | Symmetry planes at x = 0, y = 0 and z = 0 (a quarter or an eighth of a model). Without them, the opposite end faces are at the smallest coordinates. Default `true`. |

#### Shear (`type: "shear"`)

Simple shear between the end faces normal to an axis (fem.dof.shear). The face at the largest coordinate moves along the shear direction.

FElupe: `fem.dof.shear`

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `axis` | axis: `x`, `y` or `z` |  | Direction of the shear (default x). |
| `normal` | axis: `x`, `y` or `z` |  | Normal of the sheared end faces (default y). |
| `compression` | number (or an expression) |  | Displacement of the moving face along the normal, held during the shear (default 0). |
| `symmetry` | boolean |  | Symmetry plane normal to the third axis at its zero coordinate. Default `true`. |

### `symmetry.add`

Symmetry planes normal to x, y or z (fem.dof.symmetry): on a plane, the displacement component normal to it is zero and the components in the plane are free. A half, a quarter or an eighth of a model, without a load case.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `axes` | list of axis: `x`, `y` or `z` (at least 1, unique) | yes | The normals of the symmetry planes. |
| `x` | number (or an expression) |  | Coordinate of the plane normal to x (default 0), only with x in axes. |
| `y` | number (or an expression) |  | Coordinate of the plane normal to y (default 0), only with y in axes. |
| `z` | number (or an expression) |  | Coordinate of the plane normal to z (default 0), only with z in axes. |

### `mpc.add`

A multi-point constraint (fem.MultiPointConstraint): the points of a point set follow a center point rigidly, connected by a penalty. With a rotation point, they also rotate about the center point.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `points` | name of a point set or control point | yes | The point set of the connected points. |
| `center` | name of a point set or control point | yes | The center point: a control point or a point set of one point. |
| `constrained` | list of axis: `x`, `y` or `z` (at least 1, unique) | yes | The connected components (skip the others). All of them with a rotation point. |
| `multiplier` | number > 0 (or an expression) |  | The penalty of the relative displacements (default 1000). |
| `rotation` | name of a point set or control point |  | The rotation point: a control point or a point set of one point, whose values are the rotations about the center point in rad (its coordinates are not used). |

### `cartesian.add`

A Cartesian constraint (fem.CartesianConstraint, #421): the points of a point set held or moved in the directions of a rotated coordinate system by a penalty, the other directions free, e.g. points that slide on an inclined plane. The coordinate system is fixed in space: e1, e2 and e3 = e1 × e2, normalized by the script. An item of the steps; a ramp of a step moves the points like a boundary, and it may be the curve of a job.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `points` | name of a point set or control point | yes | The point set of the constrained points. |
| `e1` | three numbers `[x, y, z]` | yes | The first base vector e1 of the coordinate system, e.g. the normal of an inclined plane. |
| `e2` | three numbers `[x, y, z]` |  | The second base vector e2, orthogonal to e1 (default 0, 1, 0). None in a 2D model: there, e2 is e1 turned by 90° about z. |
| `constrained` | list of `1`, `2` or `3` (at least 1, unique) | yes | The constrained directions of e1, e2 and e3 (skip the others). |
| `value` | number or list of 1 to 3 numbers (or an expression) |  | Prescribed displacement in the constrained directions (default 0): one number for all of them, or one number per constrained direction in the order 1, 2, 3. |
| `multiplier` | number > 0 (or an expression) |  | The penalty per point and direction (default 1000). |

### `cylindrical.add`

A cylindrical constraint (fem.CylindricalConstraint, #422): the points of a point set held or moved radially, around and along an axis by a penalty, the other directions free, e.g. points that slide in a rigid sleeve (radially only) or the end of a bushing that is turned (around the axis). The directions r, theta and z are those of each point about the axis, evaluated in the deformed configuration; in a 2D model (plane strain), the axis is z and the directions are r and theta. An item of the steps; a ramp of a step moves the points like a boundary, and it may be the curve of a job.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `points` | name of a point set or control point | yes | The point set of the constrained points, none of them on the axis if they are constrained radially or around it. |
| `center` | three numbers `[x, y, z]` |  | A point on the axis (default: the origin). |
| `axis` | three numbers `[x, y, z]` |  | The direction of the axis (default 0, 0, 1; any length). In a 2D model, the axis is z. |
| `constrained` | list of `r`, `theta` or `z` (at least 1, unique) | yes | The constrained directions: radially (r), around the axis (theta) and along it (z); the others are free. |
| `value` | number or list of 1 to 3 numbers (or an expression) |  | Prescribed displacement in the constrained directions (default 0): one number for all of them, or one number per constrained direction in the order r, theta, z. Around the axis, the arc length on the undeformed radius: the points at the radius R turn by the angle value / R. |
| `multiplier` | number > 0 (or an expression) |  | The penalty per point and direction (default 1000). |

### `contact.add`

A contact of points with a rigid surface (#220): fem.ContactRigidPlane or fem.ContactRigidCylinder, an item of the steps like the constraints. The penalty of the contact is a factor of the mean stiffness of the solid bodies at the points.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `points` | name of a point set, control point or face set | yes | The points that may touch the surface: a point set, or the points of a face set. |
| `surface` | name of a rigid surface | yes | The rigid surface. |
| `friction` | number ≥ 0 (or an expression) |  | The Coulomb friction coefficient (default 0, without friction). |
| `multiplier` | number > 0 (or an expression) |  | The factor of the penalty of the contact, times the mean stiffness of the solid bodies at the points (default 1). |
| `elastic_slip` | number > 0 (or an expression) |  | The allowable elastic slip of sticking points (default none: a constant tangential penalty), e.g. 0.5 % to 1 % of the size of a cell. |

### `bodycontact.add`

A contact between the surfaces of solid bodies (felupe-contact, #462, ADR 0026): of two sections, of the bodies of the mesh of one section, or of a body with itself. A penalty contact (felupe_contact.SolidBodyContact, springs between the surfaces) or a stress-based contact by Nitsche's method (felupe_contact.SolidBodyContactNitsche, #670, the contact pressure from the stresses of the bodies) of the faces on the outline of the meshes, with an optional Coulomb friction (#463), an item of the steps like the constraints; off in a step that leaves out one of its sections. The points of the secondary surface are projected onto the faces of the primary surface. The sections need hexahedrons, tetrahedrons, quads or triangles, linear or quadratic, also of different cell types of the two surfaces (felupe-contact 0.3.1, #664) and of the MINI element, linear tetrahedrons and triangles on mixed fields (felupe-contact 0.4).

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `section` | name of a section | yes | The section of the secondary surface, on whose faces the contact is integrated: the softer and finer meshed one, e.g. the rubber of a rubber-to-metal contact. |
| `primary` | name of a section |  | The section of the primary surface (default: the same section, so all bodies of its mesh may touch each other). |
| `points` | name of a point set or control point |  | A point set that limits the faces of the secondary surface: those on the outline of the section with all their points in the set (default: all faces on the outline). |
| `points_primary` | name of a point set or control point |  | A point set that limits the faces of the primary surface, like points. |
| `method` | `penalty` or `nitsche` |  | The method of the contact (default penalty): penalty, a stiff spring per unit penetration between the surfaces (felupe_contact.SolidBodyContact), or nitsche, the contact pressure from the normal stress of the bodies at the surface with a small stabilizing penalty term (Nitsche's method, felupe_contact.SolidBodyContactNitsche, #670): consistent, with much less penetration at the same penalty. Both take sections of mixed fields (the stress-based one since felupe-contact 0.6). |
| `penalty` | number > 0 (or an expression) |  | The penalty stiffness, a contact pressure per unit penetration, or the Nitsche parameter of the stress-based method, a contact pressure per unit gap (default: estimated from the stiffness of the solid bodies at the surfaces, times the scale). |
| `penalty_scale` | number > 0 (or an expression) |  | The factor of the estimated penalty stiffness or Nitsche parameter (default 10). Increase it to reduce the penetration, decrease it if the Newton-Raphson method does not converge. Not used with a penalty. |
| `smoothing` | number ≥ 0 (or an expression) |  | The length of the transition of the regularized penalty law (default 1 % of the size of the faces); 0 turns the regularization off. |
| `two_pass` | boolean |  | Evaluate the contact twice with the roles of the surfaces exchanged (default false for the penalty method, true for the stress-based one): no bias of the choice of the secondary surface, in twice the time. The penalty method takes half of the contact potential each, the stress-based one weights the tractions of both passes by the stiffness of the bodies, so the stress of the softer body counts. Redundant if both surfaces have all faces on the outline of their sections. |
| `max_distance` | number > 0 (or an expression) |  | The largest penetration of a point of the secondary surface into a face of the primary surface in the last converged state that the contact search considers (default the size of the faces); within a substep, it is enlarged by the motion of the surfaces. Smaller than the thickness of a body. |
| `max_gap` | number > 0 (or an expression) |  | The largest gap of a point of the secondary surface in front of the primary surface that the contact search considers (default half of the size of the faces). A stress-based contact is active as long as the gap is smaller than its normal stress per penalty, also at small positive gaps of compressive stresses. Only with the stress-based method (nitsche). |
| `candidates` | integer ≥ 1 (or an expression) |  | The number of faces of the primary surface that the contact search evaluates per point of the secondary surface (default 8). |
| `tolerance` | number ≥ 0 (or an expression) |  | The relative tolerance of the natural coordinates of a valid projection (default 0.1). |
| `facing` | number ≥ -1, ≤ 1 (or an expression) |  | The least opposition of the outward normals of two faces that may touch (default 0.1); -1 turns it off. |
| `self_contact` | boolean |  | Faces of the same body may touch each other (default false), e.g. the walls of a tube squeezed flat. The largest distance must be smaller than the thickness of a body. |
| `geometric_stiffness` | boolean |  | The geometric part of the stiffness of the contact (default true), for the quadratic convergence of the Newton-Raphson method. Default `true`. |
| `friction` | number ≥ 0 (or an expression) |  | The Coulomb friction coefficient (default 0, without friction): a point of the secondary surface sticks to the primary surface until its tangential traction reaches the friction coefficient times the contact pressure, then it slides. A frictional contact depends on the path of the load. |
| `elastic_slip` | number > 0 (or an expression) |  | The allowable elastic slip of sticking points (default 1 % of the size of the faces): a point starts to slide at this slip, independent of the contact pressure. Decrease it to reduce the slip of sticking points, increase it if the Newton-Raphson method does not converge. Only with friction, not with a tangential penalty, and only with the penalty method. |
| `penalty_tangential` | number > 0 (or an expression) |  | A constant tangential penalty stiffness, a tangential traction per unit elastic slip, instead of the elastic slip of the penalty method; of the stress-based method, the tangential Nitsche parameter (default the Nitsche parameter). Only with friction. |
| `symmetric` | boolean |  | The symmetric part of the stiffness matrix of the friction (default false), for the iterative methods minres and cg, which need a symmetric matrix. The consistent stiffness matrix of the friction is not symmetric, and its symmetric part converges more slowly. Only with friction and the penalty method. |

### `load.add`

A point load (fem.PointLoad): a force at every point of a point set or at a control point, an item of the steps. A ramp of a step scales the force.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `points` | name of a point set, control point or rigid surface | yes | The point set or the control point of the load. |
| `force` | three numbers `[x, y, z]` | yes | The force fx, fy, fz at every point. |

### `pressure.add`

A pressure on the faces of a face set (fem.SolidBodyPressure), an item of the steps: a force per deformed area, normal to the faces. A positive pressure pushes onto the faces, a negative one pulls. A ramp of a step scales the pressure.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `faces` | name of a face set | yes | The face set of the pressure. |
| `pressure` | number (or an expression) | yes | The pressure; positive pushes onto the faces. |

### `surfaceload.add`

A surface load on the faces of a face set (fem.SolidBodyForce on the boundary region of the face set), an item of the steps: a force per undeformed area in a given direction (a traction), or a total force spread over the undeformed area of the faces. It is a dead load, whose total force does not change with the deformation. A ramp of a step scales the load.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `faces` | name of a face set | yes | The face set of the surface load. |
| `load` | three numbers `[x, y, z]` | yes | The load: the traction tx, ty, tz (a force per undeformed area), or with total the total force fx, fy, fz of the faces. |
| `total` | boolean |  | The load is the total force of the faces, spread over their undeformed area (default false: a traction per undeformed area). |

### `bodyforce.add`

A body force on the cells of a section (fem.SolidBodyForce), an item of the steps: a force per undeformed volume, the density times an acceleration, e.g. the weight of the section under gravity. A ramp of a step scales the acceleration.

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `section` | name of a section | yes | The section of the body force. |
| `acceleration` | three numbers `[x, y, z]` | yes | The acceleration ax, ay, az, e.g. gravity [0, 0, -9810] in mm/s². |
| `density` | number (or an expression) | yes | The density of the section, e.g. 7.85e-9 t/mm³ of steel. |

### `step.add`

A step with its items and boundaries (all by default), optionally ramping items, each with its own values (fem.Step).

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `sections` | names of sections (at least 1, unique) |  | Sections whose solid bodies are items of the step (default: all). |
| `constraints` | names of multi-point constraints, Cartesian constraints, cylindrical constraints or contacts (unique) |  | Multi-point constraints, Cartesian and cylindrical constraints and contacts that are items of the step (default: all, without the contacts between bodies of a section that the step leaves out); an empty list: none (#563). |
| `loads` | names of point loads, pressures, surface loads or body forces (unique) |  | Point loads, pressures, surface loads and body forces that are items of the step (default: all, without the body forces of a section that the step leaves out, #700); an empty list: none (#563). |
| `boundaries` | names of boundaries, load cases or symmetry planes (unique) |  | Boundaries, load cases and symmetry planes of the step (default: all); an empty list: none (#563). A boundary that the step does not have is off in it: its points are free, and its reaction force is released at once. |
| `switched_on` | `step` or `job` |  | The values of the boundaries that the step switches on, those that the step evaluated before it does not have: the displacements of their points at the start of the step (default), or at the start of the job (of a boundary that was on then, its values then). A ramp of such a boundary is relative to these values. |
| `ramp` | object |  | Ramp the values of items with fem.math.linsteps([start, end], num), with the same number of increments for all items, or with the columns of a table, one substep per row (#684), and the time of the step over its duration (#683) or of a column of the table. |
| `ramp.num` | integer ≥ 1 (or an expression) |  | Increments of the step (not with a table, whose rows are the substeps). |
| `ramp.duration` | number ≥ 0 (or an expression) |  | The time of the step, from its start (#683): the time increments of the time-dependent materials, the same for all substeps. Without it, the step takes no time. A step with a duration may ramp no items, e.g. to hold its boundaries for relaxation or creep. |
| `ramp.table` | object |  | A table of the ramp of a step (#684): a CSV file next to the project, like a mesh file or a measurement, read with the rules of the measurements (ADR 0029). Each row with numbers in the used columns is a substep, the rows are not reduced. |
| `ramp.table.file` | string | yes | File name of the table, a CSV file, e.g. history.csv. |
| `ramp.table.time_column` | integer ≥ 1 |  | The column of the time of the step, the first column is 1: its values relative to its first row are the times of the substeps, instead of a duration (#683). |
| `ramp.table.delimiter` | `comma`, `semicolon`, `tab` or `space` |  | The delimiter of the columns: comma, semicolon, tab or spaces (detected by default). |
| `ramp.table.decimal` | `point` or `comma` |  | The decimal separator: point or comma (detected by default). |
| `ramp.table.skip_rows` | integer ≥ 0 |  | The number of rows before the data, e.g. of a header (detected by default: the rows before the first row of numbers). |
| `ramp.items` | list of objects | yes | The ramped items, each with its own values; none only with a duration (#683). |
| `ramp.items[].target` | name of a boundary, load case, point load, pressure, surface load, body force, Cartesian constraint or cylindrical constraint | yes | The ramped boundary, load case, Cartesian or cylindrical constraint, point load, pressure, surface load or body force. |
| `ramp.items[].start` | number or list of 1 to 3 numbers (or an expression) |  | Value at the start of the step (default 0); of a boundary with several constrained components one number for all of them, or one per component in the order x, y, z (of a Cartesian constraint per direction in the order 1, 2, 3, of a cylindrical constraint r, theta, z). |
| `ramp.items[].end` | number or list of 1 to 3 numbers (or an expression) |  | Value at the end of the step; of a boundary with several constrained components one number for all of them, or one per component in the order x, y, z (of a Cartesian constraint per direction in the order 1, 2, 3, of a cylindrical constraint r, theta, z). |
| `ramp.items[].column` | integer ≥ 1 or list of 1 to 3 integers ≥ 1 |  | The column of the table of the ramp of its values, the first column is 1 (#684); of a boundary with several constrained components one column for all of them, or one per component in the order x, y, z (of a Cartesian constraint per direction in the order 1, 2, 3, of a cylindrical constraint r, theta, z). |
| `ramp.items[].factor` | number (or an expression) |  | Factor of the values of the column, e.g. 0.001 for a displacement in mm of a model in m (default 1). Default `1`. |

### `job.add`

A job evaluating steps one after another (fem.Job), from the undeformed model or from the end of an earlier job (start, #572). The jobs run in the order of their creation. With a curve, the force-displacement curve of a boundary, a load case, a Cartesian or cylindrical constraint or a point load is recorded (fem.CharacteristicCurve).

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | name | yes | Name of the object. |
| `start` | name of a job |  | The job that this job starts from (a restart, #572): an earlier job, whose end state it takes, with its displacements, the state variables of its materials and the values of its boundaries. Without it, the job starts from the undeformed, unloaded model. Jobs that start from the same job are independent of each other. |
| `steps` | names of steps (at least 1) | yes | Steps evaluated one after another, in this order; a step may be repeated, e.g. load, unload, load. |
| `curve` | name of a boundary, load case, point load, Cartesian constraint or cylindrical constraint |  | The boundary, load case, Cartesian or cylindrical constraint or point load of the force-displacement curve. Of a Cartesian constraint, the displacement of its first point and the force of the solid bodies at its points, in its directions 1, 2 and 3. Of a cylindrical constraint, the displacement of its first point in its directions r, theta (the arc length on its undeformed radius) and z, and the sum of the forces of the solid bodies at its points, each in the directions r, theta and z of its point: of points on one radius R, the moment about the axis is R times the force around it. |
| `tol` | number > 0 (or an expression) |  | Tolerance of the Newton-Raphson method: the norm of the residual forces relative to a reference force, the reaction forces or the forces between the items (e.g. of a pressure on a solid body), if they are larger (default 0.01, like commercial codes). |
| `maxiter` | integer ≥ 1 (or an expression) |  | The maximum number of Newton iterations of a substep (default 8; with the cutback, a substep that does not converge within them is retried with a smaller increment). |
| `solver` | object |  | The linear solver of the Newton iterations (Job.evaluate(solver=...)); without it, faer of felupe-faer. |
| `solver.type` | `superlu`, `spsolve`, `pardiso`, `faer` or `iterative` | yes | SuperLU of FElupe (fem.solve.SuperLUSolver, the default of FElupe), spsolve of SciPy (the default of FElupe before v12), PARDISO of Intel oneMKL (pypardiso.spsolve: multithreaded, only in Python on the computer with the package pypardiso, #308), faer (felupe_faer.FaerSolver: supernodal LDLT with a nested dissection ordering, in the browser and in Python on the computer, #617; without a solver the default, #623) or an iterative method of SciPy. |
| `solver.method` | `minres`, `cg`, `gmres` or `bicgstab` | if `type` is `iterative` | The iterative method of scipy.sparse.linalg: minres (symmetric, also indefinite), cg (symmetric positive definite), gmres or bicgstab. |
| `solver.rtol` | number > 0, < 1 (or an expression) |  | Relative tolerance of the iterative method, relative to the norm of the residual forces (default: the tolerance of the job / 100). |
| `solver.maxiter` | integer ≥ 1 (or an expression) |  | The maximum number of iterations of the iterative method (default of SciPy). |
| `solver.precision` | `double` or `single` |  | The precision of the linear equation system of a direct solver: double (float64, the default) or single (float32: the matrix, the right-hand side and the factorization, the increment back in double precision). The model, the residual forces and the results stay in double precision; the factorization needs half the memory, and the Newton-Raphson method a few more iterations at tight tolerances. PARDISO in single precision needs a PyPardiso that factorizes in float32. faer in single precision factorizes in float32 and refines the increment in float64 against the matrix (mixed precision). |
| `cutback` | object or boolean |  | Retry a substep that does not converge with smaller increments (fem.CutbackPlugin), on by default (#653); false switches it off. Without a value, a parameter has the default of FElupe. Default `{}`. |
