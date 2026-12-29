// The visibility of the objects in the viewport: by their own eye in the
// browser, or by the eye of their group.
import { groupIdOf } from "./tree";

/**
 * The objects that the viewport does not draw: those hidden by their own eye (`hidden`,
 * see `hiddenObjects`) or by a hidden group (`group:<kind>`). The selected object is
 * drawn, except one hidden by its own eye that is not a point set.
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
