export class SceneError extends Error {
  constructor(source: string, message: string) {
    super(`${source}: ${message}`);
    this.name = "SceneError";
  }
}
