// The visibility of the objects in the viewport (#473): by their own eye in the
// browser, or by the eye of their group.
import { groupIdOf } from "./tree";

/**
 * The objects that the viewport does not draw (#473): the hidden objects, and
 * the objects of a hidden group of the tree, except the selected one, so that
 * selecting an object in the tree still shows it; a selected point set is drawn
 * even with its own eye off, as point sets are hidden by default (#636). `hidden` are the
 * objects hidden by their own eye (see `hiddenObjects` of `meshtools`), `groups`
 * the hidden groups (`group:<kind>`).
 */
export function hiddenInViewport(
  commands: readonly { command: string; name: string }[],
  hidden: ReadonlySet<string>,
  groups: ReadonlySet<string>,
  selected?: string,
): Set<string> {
  const result = new Set(hidden);
  const choice = commands.find((c) => c.name === selected);
  if (choice?.command === "pointset.add") result.delete(choice.name);
  if (groups.size === 0) return result;
  for (const command of commands) {
    if (command.name === selected) continue;
    if (groups.has(groupIdOf(command))) result.add(command.name);
  }
  return result;
}
