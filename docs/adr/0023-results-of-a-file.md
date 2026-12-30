# 0023 The results of a file

- Status: Accepted
- Date: 2026-11-23

## Context

The results of a job live in the Python worker as long as the run. A reload, a new project or a new run loses them. The export writes them as an XDMF time series for ParaView. The app should show such a file again, whatever model is open.

The file has no model: no commands, no materials, no steps and no control points. The app takes the sections, the units and the quantities of its results from the commands of the run.

## Decision

- **The XDMF export is the input format,** read with meshio. Files of the `XDMFWriterPlugin` of FElupe are read too.
- **The export has what the view needs beyond the data,** as an `Information` in the file that other programs ignore: the names of the sections, the units and the nodes of the model.
- **Two sources of results in Python,** the last run or a file, with the same methods (`_Run`, `ResultFile`). The scenes, the ranges, the extremes and the cut take everything from the source. In the app, a file is a finished run without commands.
- **Nothing is computed again from a file.** The contour offers the data of the file, at the cells or the points as they were exported. Other data than those of the export are quantities of the file, by their names and components.
- **With values at the points, every section has its own points in the file,** so an interface has the values of both sections, as in the view.
- **The data are in HDF5, and the export is a ZIP** of the `.xdmf` and the `.h5` file. The XDMF file refers to the other one by its name, and a browser saves one file per download.
- **The tensors of the strain and of the stress are an option of the export,** with nine components, the only form that all readers of ParaView take in the same order. The strain is the tensor ε, without the factor 2 of the engineering shear strains.
- **One set of results at a time:** those of a file replace those of the last run, like a new run.

## Consequences

- A scene of a file is that of its run, byte for byte. The tests compare both.
- The names of the data and the `Information` are a file format. A change of them needs a reader of the old files; the files of earlier versions, with their data in the XML, are still read.
- A new kind of result needs both sources and a name in the export.
- ParaView needs the ZIP unpacked, and shows the sections of a file with values at the points as pieces that touch.
- A file is read at once, with about three times its size in memory. A large one can be too much for a phone ([Benchmarks](../benchmarks.md#the-results-of-a-file-414)).
- h5py is a dependency of the package. The browser loads it only for an XDMF export or import.
- Not supported: files in the MCP server and the agent bridge, the curves and the control points of a file, and derived quantities of its further data.

## Alternatives

- **A results file of its own:** could have everything of a run, but would be a second format beside the one for ParaView.
- **The results in the project archive** ([ADR 0007](0007-project-archives.md)): the file grows with every substep.
- **Restoring the run from the file:** could evaluate other quantities, but needs the model, and one that matches the file.
- **The data in the XML:** one file, but about 8 times larger than the ZIP and 10 times slower to read.
- **Two files without a ZIP:** two downloads, and a renamed `.h5` file would not be found.
- **The means of the sections at their common points:** one connected mesh, but at an interface not the values of the view.
- **Tensors of six components:** the readers of ParaView disagree about their order, and they save only about 4 % of the compressed file.
- **A file beside the results of the run:** two sets of results in Python, and a choice of them in every request.
- **VTU files:** one substep per file.
- **Reading the file in the app:** a second implementation of the scenes, the cut and the extremes.

## Amendments

- 2026-12-15: The data are in HDF5, in a ZIP. Before, they were inside the XML. Files of the `XDMFWriterPlugin` and further data of a file are read.
- 2026-12-17: The times of the file are those of the time step item, if time passes in the job ([ADR 0030](0030-the-time-of-the-steps.md)).
- 2026-12-27: The data of the export are a choice, with the tensors as an option.
