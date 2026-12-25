type Listener = (event: { type: string; target: PageRequest }) => void;

export class PageRequest {
  static readNow: (address: string) => Uint8Array = () => {
    throw new Error("no page is open");
  };
  #waits = true;
  status = 0;
  statusText = "";
  readyState = 0;
  responseType = "";
  response: unknown = null;
  responseText = "";
  responseURL = "";
  timeout = 0;
  withCredentials = false;
  readonly upload = { addEventListener() {} };
  onload: Listener | null = null;
  onerror: Listener | null = null;
  onloadend: Listener | null = null;
  onreadystatechange: Listener | null = null;
  readonly #listeners = new Map<string, Set<Listener>>();
  #headers = new Headers();
  #sent: Headers | null = null;
  #dropped = false;

  #emit(type: "load" | "error" | "loadend" | "readystatechange"): void {
    const event = { type, target: this };
    this[`on${type}`]?.(event);
    for (const listener of this.#listeners.get(type) ?? []) listener(event);
  }

  open(_: string, address: string | URL, waits = true): void {
    this.#waits = waits;
    this.responseURL = String(address);
    this.readyState = 1;
  }
  setRequestHeader(name: string, value: string): void { (this.#sent ??= new Headers()).set(name, value); }
  overrideMimeType(): void {}
  getResponseHeader(name: string): string | null { return this.#headers.get(name); }
  getAllResponseHeaders(): string { return [...this.#headers].map(([name, value]) => `${name}: ${value}`).join("\r\n"); }
  addEventListener(type: string, listener: Listener): void { this.#listeners.set(type, (this.#listeners.get(type) ?? new Set()).add(listener)); }
  removeEventListener(type: string, listener: Listener): void { this.#listeners.get(type)?.delete(listener); }
  abort(): void { this.#dropped = true; }

  send(): void {
    if (this.#waits) void this.#load();
    else {
      this.#take(PageRequest.readNow(this.responseURL));
      this.status = 200;
      this.#finish("load");
    }
  }

  #take(bytes: Uint8Array<ArrayBufferLike>): void {
    if (this.responseType === "arraybuffer") this.response = bytes.slice().buffer;
    else if (this.responseType === "blob") this.response = new Blob([bytes.slice()]);
    else {
      this.responseText = new TextDecoder().decode(bytes);
      this.response = this.responseType === "json" ? JSON.parse(this.responseText) : this.responseText;
    }
  }

  #finish(outcome: "load" | "error"): void {
    if (this.#dropped) return;
    this.readyState = 4;
    this.#emit("readystatechange");
    this.#emit(outcome);
    this.#emit("loadend");
  }

  async #load(): Promise<void> {
    let outcome: "load" | "error" = "load";
    try {
      const answer = await fetch(this.responseURL, this.#sent ? { headers: this.#sent } : undefined);
      const bytes = await answer.arrayBuffer();
      this.#headers = answer.headers;
      this.status = answer.status;
      this.#take(new Uint8Array(bytes));
    } catch {
      outcome = "error";
    }
    this.#finish(outcome);
  }
}
