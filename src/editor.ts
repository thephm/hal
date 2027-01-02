// Opens a person's note outside HAL: in Obsidian through a link, or in whatever app this computer uses for .md files.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";

/** The Obsidian vault that holds a folder: the nearest folder upwards with Obsidian's own settings in it. */
export function vaultOf(folder: string): string | undefined {
  for (let at = resolve(folder); ; at = dirname(at)) {
    if (existsSync(join(at, ".obsidian"))) return at;
    if (dirname(at) === at) return undefined;
  }
}

/**
 * See https://obsidian.md/help/uri. On the computer with the notes the whole path is the surest. A phone has its own
 * copy somewhere else, so it gets the vault's name and the place in it, which needs a vault of the same name there.
 */
export function obsidianUrl(path: string, vault: string | undefined, here: boolean): string {
  if (here) return `obsidian://open?path=${encodeURIComponent(resolve(path))}`;
  if (!vault) return "";
  const file = relative(vault, resolve(path)).replaceAll("\\", "/").replace(/\.md$/, "");
  return `obsidian://open?vault=${encodeURIComponent(basename(vault))}&file=${encodeURIComponent(file)}`;
}

/** The path never goes through a shell's own parsing, so odd characters in a name can't be taken for a command. */
export function openFile(path: string): void {
  const file = resolve(path);
  const [command, args]: [string, string[]] = process.platform === "win32"
    ? ["powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Invoke-Item -LiteralPath $env:HAL_FILE"]]
    : [process.platform === "darwin" ? "open" : "xdg-open", [file]];
  spawn(command, args, { env: { ...process.env, HAL_FILE: file }, stdio: "ignore", detached: process.platform !== "win32", windowsHide: true })
    .on("error", (error) => console.error("Could not open the note:", error.message))
    .unref();
}
