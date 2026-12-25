import { GlobalFonts } from "@napi-rs/canvas";
import type { Project } from "../project.ts";

export const missingFonts = (project: Project): string[] => {
  const known = new Set([...project.fonts, ...GlobalFonts.families].map(({ family }) => family.toLowerCase()));
  return project.families.filter((family) => !known.has(family.toLowerCase()));
};
