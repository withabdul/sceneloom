import { expect, test } from "bun:test";
import type { Element } from "domhandler";
import { parseDocument } from "htmlparser2";
import { computeStyle } from "../src/css/computed.ts";
import { declarationsFor } from "../src/css/match.ts";
import { parseStyleSheet } from "../src/css/sheet.ts";
import { audioArguments, videoArguments } from "../src/media/encoder.ts";
import { onNotice } from "../src/notices.ts";
import { px } from "../src/values.ts";

const styleOf = (html: string, css: string) => {
  const element = parseDocument(html).children[0] as Element;
  return computeStyle(element.name, null, declarationsFor(element, parseStyleSheet(css, "test.html").rules, new Map(), "test.html"));
};

test("specificity wins over order", () => {
  expect(styleOf('<div id="a" class="b"></div>', "#a { left: 1px } .b { left: 2px }").inset.left).toEqual(px(1));
});

test("inline style wins over rules", () => {
  expect(styleOf('<div id="a" style="left:3px"></div>', "#a { left: 1px }").inset.left).toEqual(px(3));
});

test("em uses the element font size", () => {
  expect(styleOf("<div></div>", "div { margin-top: 2em; font-size: 20px }").margin.top).toEqual(px(40));
});

test("CSS that is valid but not drawn gives a notice, and invalid CSS is ignored", () => {
  const seen: string[] = [];
  onNotice((message) => seen.push(message));
  styleOf("<div></div>", "div { display: ruby; width: banana }");
  expect(seen).toContain('test.html: CSS not drawn: "display: ruby" on <div>');
  expect(seen.join()).not.toContain("banana");
});

test("audio is cut to the rendered range", () => {
  const track = { file: "a.mp3", start: 0, duration: 42, offset: 0, volume: 1, fadeIn: 0.15, fadeOut: 1.6, rate: 1, loop: false };
  expect(audioArguments([track], 1, 2.5, "quality").join(" ")).toContain("atrim=1:2.5");
  expect(audioArguments([{ ...track, start: 10 }], 1, 2.5, "quality")).toEqual(["-an"]);
});

test("final presets limit audio peaks and publish scales bitrate with resolution", () => {
  const track = { file: "a.mp3", start: 0, duration: 42, offset: 0, volume: 1, fadeIn: 0, fadeOut: 0, rate: 1, loop: false };
  expect(audioArguments([track], 0, 42, "publish").join(" ")).toContain("alimiter");
  expect(audioArguments([track], 0, 42, "quality").join(" ")).toContain("alimiter");
  expect(videoArguments("publish", 1920, 1080, 30)).toContain("14000000");
  expect(videoArguments("publish", 1920, 1080, 60)).toContain("28000000");
});
