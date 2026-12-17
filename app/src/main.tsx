import { render } from "preact";
import { MeshFiles } from "./core/meshfiles";
import { IndexedDBSession } from "./core/session";
import { ModelStore } from "./core/store";
import { registerServiceWorker } from "./service-worker";
import "./style.css";
import { App } from "./ui/App";
import { watchForUpdates } from "./updates";
import { createClient } from "./worker/client";
import { isLocal } from "./worker/local";

// the app of felupe-studio serve is served by its version of the package (#240)
if (!isLocal()) void registerServiceWorker();
// start loading Python and FElupe right away (#40): Pyodide, or the local Python
const client = createClient();
const store = new ModelStore();
// mesh files are written into the project directory of Python and read with meshio;
// scripts are written there and make meshes with the parameters of the model (#182)
const files = new MeshFiles(
  async (name, data) => {
    await client.writeFile(name, data);
    return client.inspectMesh(name);
  },
  {
    write: (name, data) => client.writeFile(name, data),
    make: (file, parameters, item) => client.makeMesh(file, parameters, item),
    // the meshes of the tools of FElupe (ADR 0019)
    generate: (commands, name, sources) =>
      client.generateMesh(commands, name, sources),
    // the kept cells of a mesh, cut by the plane of a cut of the view (#395)
    cut: (source, cut) => client.cutMesh(source, cut),
    // the scripts of materials, run once with the parameters (ADR 0025, #423)
    inspect: (file, parameters, material) =>
      client.inspectMaterial(file, parameters, material),
    // the CSV files of measurements, read with their commands (ADR 0029)
    measure: (measurement) => client.inspectMeasurement(measurement),
    // the CSV files of the tables of the ramps of steps (#684)
    table: (step) => client.inspectTable(step),
  },
);

render(
  <App
    store={store}
    client={client}
    files={files}
    // the project and its mesh files survive a reload (#57)
    session={"indexedDB" in window ? new IndexedDBSession() : undefined}
    // a newer deployment (not in the development server)
    updates={
      import.meta.env.PROD
        ? (onUpdate) => watchForUpdates(__BUILD_ID__, onUpdate)
        : undefined
    }
  />,
  document.getElementById("app")!,
);
