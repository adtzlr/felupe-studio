// Stroke icons (24 × 24), drawn with currentColor.
const PATHS = {
  // the settings of the model (#132): two sliders
  settings: "M4 8 H20 M4 16 H20 M9 5 V11 M15 13 V19",
  // a parameter of the model (#180): a variable in braces
  parameter:
    "M9 4 C6.5 4 7.5 9.5 5 12 C7.5 14.5 6.5 20 9 20 M15 4 C17.5 4 16.5 9.5 19 12 C16.5 14.5 17.5 20 15 20 M10.5 9.5 L13.5 14.5 M13.5 9.5 L10.5 14.5",
  // the browser of the model as a drawer of narrow windows (#131)
  browser:
    "M4 5 H20 M4 5 V19 H20 V5 M9 5 V19 M5.5 9 H7.5 M5.5 12 H7.5 M5.5 15 H7.5",
  new: "M6 3 H14 L19 8 V21 H6 Z M14 3 V8 H19 M12.5 11 V17 M9.5 14 H15.5",
  open: "M3 7 V19 H21 V9 H11 L9 7 Z",
  save: "M12 3 V14 M7 9 L12 14 L17 9 M4 17 V20 H20 V17",
  export: "M14 4 H20 V10 M20 4 L11 13 M18 14 V20 H4 V6 H10",
  samples: "M4 5 H10 L12 7 H20 V19 H4 Z M8 11 H16 M8 15 H13",
  undo: "M9 6 L4 11 L9 16 M4 11 H15 A5 5 0 0 1 15 21 H11",
  redo: "M15 6 L20 11 L15 16 M20 11 H9 A5 5 0 0 0 9 21 H13",
  play: "M7 4 L19 12 L7 20 Z",
  pause: "M8 5 V19 M16 5 V19",
  // playing back and forth: two arrows in opposite directions
  bounce: "M4 8 H19 M15 4 L19 8 L15 12 M20 16 H5 M9 12 L5 16 L9 20",
  stop: "M6 6 H18 V18 H6 Z",
  cube: "M12 3 L20 7.5 V16.5 L12 21 L4 16.5 V7.5 Z M4 7.5 L12 12 L20 7.5 M12 12 V21",
  chart: "M4 20 V4 M4 20 H20 M7 16 L11 11 L14 13 L19 7",
  mesh: "M12 3 L20 7.5 V16.5 L12 21 L4 16.5 V7.5 Z M4 7.5 L12 12 L20 7.5 M12 12 V21",
  cellset: "M4 4 H20 V20 H4 Z M4 9.3 H20 M4 14.6 H20 M9.3 4 V20 M14.6 4 V20",
  merge: "M6 4 V10 L12 14 L18 10 V4 M12 14 V20",
  pointset:
    "M5 6 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 M10.7 6 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 M16.4 6 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 M5 12 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 M5 18 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0",
  // a face set (#142): faces of a box, two of them marked
  faceset:
    "M4 8 L12 4 L20 8 L20 16 L12 20 L4 16 Z M4 8 L12 12 L20 8 M12 12 V20 M6 10.5 L10 12.5 M6 13.5 L10 15.5",
  material: "M12 3 A9 9 0 1 0 12 21 A9 9 0 1 0 12 3 M3 12 C 8 15, 16 15, 21 12",
  // a measurement of a test (ADR 0029): measured points in a chart
  measurement:
    "M4 20 V4 M4 20 H20 M6.8 16.5 a1.2 1.2 0 1 0 2.4 0 a1.2 1.2 0 1 0 -2.4 0 M10.3 13.5 a1.2 1.2 0 1 0 2.4 0 a1.2 1.2 0 1 0 -2.4 0 M13.8 11 a1.2 1.2 0 1 0 2.4 0 a1.2 1.2 0 1 0 -2.4 0 M17.3 6.5 a1.2 1.2 0 1 0 2.4 0 a1.2 1.2 0 1 0 -2.4 0",
  section:
    "M6 4 H18 Q20 4 20 6 V18 Q20 20 18 20 H6 Q4 20 4 18 V6 Q4 4 6 4 Z M8 12 H16",
  boundary: "M12 4 L19 16 H5 Z M4 20 H20",
  // symmetry planes (#186): a plane between mirrored halves
  symmetry: "M12 3 V21 M9 7 L4 12 L9 17 Z M15 7 L20 12 L15 17 Z",
  load: "M12 3 V17 M7 12 L12 17 L17 12 M5 21 H19",
  // a pressure (#105): arrows onto a surface
  pressure:
    "M6 3 V13 M3.5 10.5 L6 13 L8.5 10.5 M12 3 V13 M9.5 10.5 L12 13 L14.5 10.5 M18 3 V13 M15.5 10.5 L18 13 L20.5 10.5 M3 17 H21 M3 21 H21",
  // a surface load (#702): parallel arrows along a surface, at an angle
  surfaceload:
    "M4 4 L9 11 M9 11 V7.5 M9 11 H5.5 M10 4 L15 11 M15 11 V7.5 M15 11 H11.5 M16 4 L21 11 M21 11 V7.5 M21 11 H17.5 M3 15 H21 M3 19 H21",
  // a body force (#700): a block with its weight, an arrow down from its center
  bodyforce:
    "M5 3 H19 V12 H5 Z M12 7.5 V21 M8.5 17.5 L12 21 L15.5 17.5 M11 7.5 a1 1 0 1 0 2 0 a1 1 0 1 0 -2 0",
  constraint:
    "M10 12 a2 2 0 1 0 4 0 a2 2 0 1 0 -4 0 M10.6 10.6 L5 5 M13.4 10.6 L19 5 M10.6 13.4 L5 19 M13.4 13.4 L19 19 M4 4 h2 v2 h-2 z M18 4 h2 v2 h-2 z M4 18 h2 v2 h-2 z M18 18 h2 v2 h-2 z",
  point:
    "M12 7 a5 5 0 1 0 0.01 0 M12 2 V7 M12 17 V22 M2 12 H7 M17 12 H22 M11 12 a1 1 0 1 0 2 0 a1 1 0 1 0 -2 0",
  // a rigid surface (#219): a hatched plate, pressed down
  rigid:
    "M3 15 H21 M5 15 L3 18 M9 15 L7 18 M13 15 L11 18 M17 15 L15 18 M21 15 L19 18 M12 3 V11 M9 8 L12 11 L15 8",
  // a contact (#220): a ball on a hatched plate
  contact:
    "M12 6 a4.5 4.5 0 1 0 0.01 0 M3 15 H21 M5 15 L3 18 M9 15 L7 18 M13 15 L11 18 M17 15 L15 18 M21 15 L19 18",
  step: "M4 20 H9 V15 H14 V10 H19 V5",
  job: "M7 4 L19 12 L7 20 Z",
  warning: "M12 4 L21 20 H3 Z M12 10 V14 M12 17 V17.5",
  eye: "M2 12 C 5 6, 19 6, 22 12 C 19 18, 5 18, 2 12 Z M9 12 a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0",
  eyeOff: "M2 12 C 5 6, 19 6, 22 12 C 19 18, 5 18, 2 12 Z M4 4 L20 20",
  chevronRight: "M9 6 L15 12 L9 18",
  chevronDown: "M6 9 L12 15 L18 9",
  trash: "M4 7 H20 M9 7 V4 H15 V7 M6 7 L7 20 H17 L18 7",
  // copy to the clipboard (#500): a sheet in front of another one
  copy: "M9 9 H20 V20 H9 Z M5 15 V4 H16",
  // the chosen item of a choice in a menu, e.g. of the theme (#375)
  check: "M5 12.5 L10 17.5 L19 7",
  // the themes (#375): a moon, a sun and a screen of the system
  themeDark: "M20 14.5 A8.5 8.5 0 1 1 9.5 4 A6.8 6.8 0 0 0 20 14.5 Z",
  themeLight:
    "M12 8 A4 4 0 1 0 12 16 A4 4 0 1 0 12 8 M12 2.5 V5 M12 19 V21.5 M2.5 12 H5 M19 12 H21.5 M5.3 5.3 L7 7 M17 17 L18.7 18.7 M5.3 18.7 L7 17 M17 7 L18.7 5.3",
  themeSystem: "M3 5 H21 V16 H3 Z M8.5 20 H15.5 M12 16 V20",
  // the command line behind a button of a compact layout (#378): a prompt
  terminal: "M3 5 H21 V19 H3 Z M7 9.5 L10 12 L7 14.5 M12.5 15 H17",
  // the commands of the model in their order (#527): a numbered list
  history: "M9 6 H20 M9 12 H20 M9 18 H20 M4 5 L5 4.5 V7.5 M4 17 H6 L4 19.5 H6",
  // the toolbar of a view (#530): fit the model into a frame, the views of the axes,
  // the settings of the camera, and the toggles of the parts of a view
  fit: "M4 9 V4 H9 M15 4 H20 V9 M20 15 V20 H15 M9 20 H4 V15 M9 9 H15 V15 H9 Z",
  axes: "M6 18 V4 M6 18 H20 M6 18 L13 11 M3.5 6.5 L6 4 L8.5 6.5 M17.5 15.5 L20 18 L17.5 20.5",
  // the turntable of a view (#585): a record with its label, and the tone arm
  turn: "M3 13 a8 8 0 1 0 16 0 a8 8 0 1 0 -16 0 M8.5 13 a2.5 2.5 0 1 0 5 0 a2.5 2.5 0 1 0 -5 0 M11 13 h0.01 M20.5 3 V9 L15.5 14",
  camera:
    "M3 8 H7.5 L9.5 5 H14.5 L16.5 8 H21 V19 H3 Z M9 13.5 a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0",
  // the nodes of a mesh: a grid of points
  nodes:
    "M3.7 5 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 M10.7 5 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 M17.7 5 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 M3.7 12 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 M10.7 12 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 M17.7 12 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 M3.7 19 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 M10.7 19 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 M17.7 19 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0",
  // the edges of the cells: a grid of quads, one of them split
  edges: "M4 4 H20 V20 H4 Z M12 4 V20 M4 12 H20 M12 20 L20 12",
  // the minimum and the maximum: a marker up and one down
  extremes: "M12 3 L16.5 9.5 H7.5 Z M12 21 L7.5 14.5 H16.5 Z",
  // a card of values in a table, e.g. of the control points
  table: "M4 5 H20 V19 H4 Z M4 10 H20 M4 14.5 H20 M10 10 V19",
  // the commands of the ribbon (#537), where the kind of the object they make
  // repeats: an import into a box, three primitive shapes, a shape turned into
  // another one, code of a script
  import: "M3 12 H14 M10 8 L14 12 L10 16 M9 7 V4 H20 V20 H9 V17",
  primitives:
    "M3.5 3.5 H10.5 V10.5 H3.5 Z M13.5 7 a3.5 3.5 0 1 0 7 0 a3.5 3.5 0 1 0 -7 0 M12 13 L17 21 H7 Z",
  operations:
    "M3.5 13.5 H10.5 V20.5 H3.5 Z M17 3.5 L21 7.5 L17 11.5 L13 7.5 Z M7 10 Q7 5 11 5 M9 3 L11 5 L9 7",
  script: "M8 7 L3 12 L8 17 M16 7 L21 12 L16 17 M14 5 L10 19",
  // the groups of the materials: their curves of stress over strain
  linear: "M4 20 V4 M4 20 H20 M4 20 L18 6",
  hyperelastic: "M4 20 V4 M4 20 H20 M4 20 C 6 11, 14 17, 18 4",
  plastic: "M4 20 V4 M4 20 H20 M4 20 L9 9 C 12 7.5, 15 7, 19 6.5",
  // a stress that rises with a strain and relaxes at a held strain (#683)
  viscoelastic: "M4 20 V4 M4 20 H20 M4 20 L8 6 C 10 12, 14 14.5, 19 15",
  // a loading and a softer unloading of a cycle: the hysteresis of MORPH (#688)
  inelastic: "M4 20 V4 M4 20 H20 M4 20 C 6 10, 13 8, 19 5 C 13 14, 8 17, 4 20",
  // the formulations of the sections: a displaced cell, a cell squeezed at a
  // constant volume, and a medium between two bodies
  displacement: "M3 6 H11 V18 H3 Z M14 12 H21 M18 9 L21 12 L18 15",
  incompressible:
    "M8 6 Q12 3 16 6 V18 Q12 21 8 18 Z M2 12 H5.5 M3.5 10 L5.5 12 L3.5 14 M22 12 H18.5 M20.5 10 L18.5 12 L20.5 14",
  thirdMedium:
    "M3 4 H8 V20 H3 Z M16 4 H21 V20 H16 Z M11.2 7 a0.8 0.8 0 1 0 1.6 0 a0.8 0.8 0 1 0 -1.6 0 M11.2 12 a0.8 0.8 0 1 0 1.6 0 a0.8 0.8 0 1 0 -1.6 0 M11.2 17 a0.8 0.8 0 1 0 1.6 0 a0.8 0.8 0 1 0 -1.6 0",
  // a load case of a material test: a specimen pulled at both ends
  loadcase:
    "M9 7 H15 V17 H9 Z M12 7 V2.5 M10 4.5 L12 2.5 L14 4.5 M12 17 V21.5 M10 19.5 L12 21.5 L14 19.5",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      class="icon"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
