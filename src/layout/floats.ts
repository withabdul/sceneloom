interface FloatBox {
  side: "left" | "right";
  top: number;
  bottom: number;
  edge: number;
}

export class FloatField {
  readonly boxes: FloatBox[] = [];

  left(top: number, bottom: number): number { return Math.max(0, ...this.#beside("left", top, bottom)); }
  right(top: number, bottom: number): number { return Math.max(0, ...this.#beside("right", top, bottom)); }

  #beside(side: FloatBox["side"], top: number, bottom: number): number[] {
    return this.boxes.filter((box) => box.side === side && box.top < bottom - 0.01 && box.bottom > top + 0.01).map(({ edge }) => edge);
  }

  below(side: "left" | "right" | "both"): number {
    return Math.max(0, ...this.boxes.filter((box) => side === "both" || box.side === side).map(({ bottom }) => bottom));
  }

  place(side: FloatBox["side"], width: number, height: number, from: number, room: number): { x: number; y: number } {
    let y = from;
    for (;;) {
      const [left, right] = [this.left(y, y + height), this.right(y, y + height)];
      if (left + right + width <= room + 0.01 || (!left && !right)) {
        this.boxes.push({ side, top: y, bottom: y + height, edge: (side === "left" ? left : right) + width });
        return { x: side === "left" ? left : room - right - width, y };
      }
      y = Math.min(...this.boxes.filter(({ bottom }) => bottom > y + 0.01).map(({ bottom }) => bottom));
    }
  }
}
