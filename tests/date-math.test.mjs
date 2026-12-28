// Runs the inline scripts of date-calc and age-calc against a stub DOM and a
// fixed clock, so the pages' own date arithmetic is what gets tested.
// Run: node --test tests/date-math.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const inlineScript = (page) => {
  const html = fs.readFileSync(path.join(root, page, "index.html"), "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1, `${page}: expected one inline script`);
  return scripts[0][1];
};

// A Date whose "now" is fixed; everything else is the real Date.
const clockAt = (year, month, day) => {
  const now = new Date(year, month - 1, day, 12, 0, 0).getTime();
  return class extends Date {
    constructor(...args) {
      if (args.length === 0) super(now);
      else super(...args);
    }
    static now() {
      return now;
    }
    toLocaleDateString() {
      return [this.getFullYear(), this.getMonth() + 1, this.getDate()].join("-");
    }
  };
};

// Swallows every DOM call the scripts make while setting up.
const anything = () =>
  new Proxy(function () {}, {
    get: (target, key) => (key in target ? target[key] : anything()),
    set: () => true,
    apply: () => anything(),
  });

// date-calc: returns the date the page shows for the given inputs, as y-m-d.
const dateCalc = (today, steps, direction = "future") => {
  const elements = {};
  const element = (id) =>
    (elements[id] ??= {
      textContent: "",
      classList: { add() {}, remove() {} },
      listeners: {},
      addEventListener(type, fn) {
        this.listeners[type] = fn;
      },
    });
  let ready;
  const document = {
    addEventListener: (type, fn) => {
      if (type === "DOMContentLoaded") ready = fn;
    },
    getElementById: element,
    querySelectorAll: () =>
      steps.map(([amount, unit]) => ({
        querySelector: (selector) => ({
          value: selector === ".amount" ? String(amount) : unit,
        }),
      })),
  };
  new Function("document", "Date", inlineScript("date-calc"))(
    document,
    clockAt(...today),
  );
  ready();
  if (direction === "past") element("past-btn").listeners.click();
  return element("calculated-date").textContent.split(" ")[0];
};

// age-calc: returns the text the page shows for an event on `start`.
const ageCalc = (today, start) => {
  const calculateTimeAgo = new Function(
    "document",
    "localStorage",
    "Date",
    "console",
    `${inlineScript("age-calc")}\n;return calculateTimeAgo;`,
  )(anything(), { getItem: () => null, setItem() {} }, clockAt(...today), {
    log() {},
    warn() {},
    error() {},
  });
  return calculateTimeAgo(start);
};

test("date-calc: plain cases", () => {
  assert.equal(dateCalc([2027, 1, 15], [[1, "months"]]), "2027-2-15");
  assert.equal(dateCalc([2027, 1, 15], [[2, "weeks"]]), "2027-1-29");
  assert.equal(dateCalc([2027, 1, 31], [[1, "days"]]), "2027-2-1");
  assert.equal(dateCalc([2027, 6, 15], [[1, "years"]]), "2028-6-15");
  assert.equal(dateCalc([2027, 3, 15], [[1, "months"]], "past"), "2027-2-15");
});

test("date-calc: adding months from a month end stays in the target month", () => {
  assert.equal(dateCalc([2027, 1, 31], [[1, "months"]]), "2027-2-28");
  assert.equal(dateCalc([2028, 1, 31], [[1, "months"]]), "2028-2-29");
  assert.equal(dateCalc([2027, 12, 31], [[2, "months"]]), "2028-2-29");
  assert.equal(dateCalc([2027, 5, 31], [[1, "months"]]), "2027-6-30");
  assert.equal(dateCalc([2027, 1, 31], [[2, "months"]]), "2027-3-31");
});

test("date-calc: subtracting months from a month end stays in the target month", () => {
  assert.equal(dateCalc([2027, 3, 31], [[1, "months"]], "past"), "2027-2-28");
  assert.equal(dateCalc([2027, 7, 31], [[1, "months"]], "past"), "2027-6-30");
});

test("date-calc: years from 29 February land on 28 February", () => {
  assert.equal(dateCalc([2028, 2, 29], [[1, "years"]]), "2029-2-28");
  assert.equal(dateCalc([2028, 2, 29], [[1, "years"]], "past"), "2027-2-28");
  assert.equal(dateCalc([2028, 2, 29], [[4, "years"]]), "2032-2-29");
});

test("age-calc: plain cases", () => {
  assert.equal(ageCalc([2027, 3, 15], "2027-03-15"), "today");
  assert.equal(ageCalc([2027, 3, 15], "2027-03-05"), "10 days ago");
  assert.equal(ageCalc([2027, 3, 15], "2027-01-10"), "2 months, 5 days ago");
  assert.equal(ageCalc([2027, 3, 15], "2026-03-15"), "1 year ago");
  assert.equal(ageCalc([2027, 3, 5], "2027-01-20"), "1 month, 13 days ago");
  assert.equal(ageCalc([2027, 4, 30], "2027-03-31"), "30 days ago");
  assert.equal(ageCalc([2027, 2, 28], "2027-01-31"), "28 days ago");
});

test("age-calc: start day that the month before today does not have", () => {
  assert.equal(ageCalc([2027, 3, 1], "2027-01-31"), "1 month, 1 day ago");
  assert.equal(ageCalc([2027, 3, 2], "2027-01-30"), "1 month, 2 days ago");
  assert.equal(ageCalc([2028, 3, 1], "2028-01-30"), "1 month, 1 day ago");
  assert.equal(ageCalc([2027, 3, 1], "2026-12-31"), "2 months, 1 day ago");
  assert.equal(ageCalc([2027, 5, 1], "2027-03-31"), "1 month, 1 day ago");
});
