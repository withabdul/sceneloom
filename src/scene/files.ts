import { existsSync } from "node:fs";
import path from "node:path";
import { SceneError } from "../errors.ts";
import { notice } from "../notices.ts";
import { cached, REMOTE } from "../remote.ts";

export const sourceFolders = new Set<string>();

const PAGE_ORIGIN = /^http:\/\/localhost\//;

export const withoutPageOrigin = (address: string): string => address.replace(PAGE_ORIGIN, "");

export const locate = (directory: string, source: string, address: string): string => {
  const reference = withoutPageOrigin(address);
  if (REMOTE.test(reference)) return cached(reference, source);
  const clean = decodeURIComponent(reference.replace(/[?#].*$/, ""));
  const candidates = [path.resolve(directory, path.dirname(source), clean), path.resolve(directory, clean), ...[...sourceFolders].map((folder) => path.resolve(directory, folder, clean))];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new SceneError(source, `file not found: ${address}`);
  return found;
};

export const findFile = (directory: string, source: string, reference: string): string | null => {
  try {
    return locate(directory, source, reference);
  } catch (error) {
    notice((error as Error).message);
    return null;
  }
};
