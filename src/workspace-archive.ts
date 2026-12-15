import { existsSync, mkdirSync, writeFileSync } from "fs";
import { dirname, isAbsolute, relative, resolve, sep } from "path";
import AdmZip from "adm-zip";

const CURRENT_PREFIX = "current/";

/**
 * Whether `target` lies inside `root`. `root` itself counts as outside: no
 * archive entry may stand for the extraction folder.
 */
export function isInside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/**
 * Write the `current/` entries of a workspace export under `targetDir`.
 * Returns the paths written, relative to `targetDir`.
 *
 * Every entry is checked before anything is written: an entry that would land
 * outside `targetDir` (`../`, absolute path) rejects the whole archive, so a
 * crafted export cannot overwrite files elsewhere on the machine (Zip Slip).
 */
export function extractWorkspaceArchive(zipBuffer: Buffer, targetDir: string): string[] {
  const root = resolve(targetDir);
  const entries = new AdmZip(zipBuffer)
    .getEntries()
    .filter((entry) => entry.entryName.startsWith(CURRENT_PREFIX))
    .map((entry) => ({ entry, relativePath: entry.entryName.slice(CURRENT_PREFIX.length) }))
    .filter(({ relativePath }) => relativePath !== "");

  const planned = entries.map(({ entry, relativePath }) => {
    const target = resolve(root, relativePath);
    if (!isInside(root, target)) {
      throw new Error(
        `Refused workspace export: entry "${entry.entryName}" would be written outside ${root}`
      );
    }
    return { entry, relativePath, target };
  });

  if (!existsSync(root)) {
    mkdirSync(root, { recursive: true });
  }

  const written: string[] = [];
  for (const { entry, relativePath, target } of planned) {
    if (entry.isDirectory) {
      mkdirSync(target, { recursive: true });
      continue;
    }
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, entry.getData());
    written.push(relativePath);
  }
  return written;
}
