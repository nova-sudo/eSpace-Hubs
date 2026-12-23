import assert from "node:assert/strict";
import test from "node:test";
import { readResult } from "./host.js";

const data = { goals: [1] };
const words = { type: "text", text: "2 weeks missing." };
const json = { type: "text", text: JSON.stringify(data) };

test("readResult reads the data when words come before it and the chat app drops structuredContent", () => {
  assert.deepEqual(readResult({ content: [words, json] }), data);
  assert.deepEqual(readResult({ content: [json] }), data);
  assert.deepEqual(readResult({ content: [words, json], structuredContent: { text: "x", ...data } }), { text: "x", ...data });
});

test("readResult gives an error's own words, and says so when there is no data", () => {
  assert.throws(() => readResult({ isError: true, content: [words] }), /2 weeks missing/);
  assert.throws(() => readResult({ content: [words] }), /couldn't be shown as a card/);
});
