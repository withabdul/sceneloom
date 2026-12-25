import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import { notice } from "./notices.ts";

export const NATIVE_VERSIONS = { gl: "10.0.0-rc.3", webgpu: "0.6.2" } as const;

const STORE = path.join(homedir(), ".sceneloom", "packages");
const PATIENCE = 300_000;
const near = createRequire(import.meta.url);

const pause = (milliseconds: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);

const claim = (lock: string): boolean => {
  try {
    mkdirSync(lock);
    return true;
  } catch {
    return false;
  }
};

const isStale = (lock: string): boolean => {
  try {
    return Date.now() - statSync(lock).mtimeMs > PATIENCE;
  } catch {
    return false;
  }
};

const install = (wanted: string, home: string): void => {
  const partial = `${home}.partial`;
  rmSync(partial, { recursive: true, force: true });
  mkdirSync(partial, { recursive: true });
  writeFileSync(path.join(partial, "package.json"), JSON.stringify({ private: true }));
  const { status, stderr } = spawnSync(`npm install ${wanted} --no-audit --no-fund --loglevel=error`, { cwd: partial, shell: true, windowsHide: true, encoding: "utf8", timeout: PATIENCE });
  if (status !== 0) throw new Error(`cannot install ${wanted}, which this scene needs: ${(stderr || "npm did not finish").trim()}`);
  renameSync(partial, home);
};

const installOnce = (wanted: string, home: string): void => {
  const lock = `${home}.lock`;
  mkdirSync(STORE, { recursive: true });
  while (!existsSync(home)) {
    if (isStale(lock)) rmSync(lock, { recursive: true, force: true });
    if (!claim(lock)) {
      pause(200);
      continue;
    }
    try {
      if (existsSync(home)) return;
      notice(`${wanted} was downloaded once to ${STORE} because this scene needs it`);
      install(wanted, home);
    } finally {
      rmSync(lock, { recursive: true, force: true });
    }
  }
};

export const loadNative = <T>(name: keyof typeof NATIVE_VERSIONS): T => {
  try {
    return near(name) as T;
  } catch (error) {
    if ((error as { code?: string }).code !== "MODULE_NOT_FOUND") throw error;
  }
  const home = path.join(STORE, `${name}-${NATIVE_VERSIONS[name]}`);
  installOnce(`${name}@${NATIVE_VERSIONS[name]}`, home);
  return createRequire(path.join(home, "package.json"))(name) as T;
};
