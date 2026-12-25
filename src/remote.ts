import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { SceneError } from "./errors.ts";

const STORE = path.join(homedir(), ".sceneloom", "files");

export const REMOTE = /^(https?:)?\/\//;

export const cached = (address: string, source: string, store = STORE): string => {
  const { href: url } = new URL(address.startsWith("//") ? `https:${address}` : address);
  const extension = path.extname(new URL(url).pathname).replace(/[^.\w]/g, "");
  const file = path.join(store, createHash("sha256").update(url).digest("hex").slice(0, 32) + extension);
  if (existsSync(file)) return file;
  mkdirSync(store, { recursive: true });
  const partial = `${file}.${randomUUID()}`;
  const result = spawnSync("curl", ["-fsSL", "--max-time", "60", "--retry", "2", "-o", partial, "--", url], { windowsHide: true, encoding: "utf8" });
  if (result.status !== 0) {
    rmSync(partial, { force: true });
    throw new SceneError(source, `cannot download ${url}: ${(result.stderr || result.error?.message || "").trim()}`);
  }
  if (existsSync(file)) rmSync(partial, { force: true });
  else renameSync(partial, file);
  return file;
};
