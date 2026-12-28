// Runs the inline scripts of recipe-calc, calibration-quiz, card-count and
// discord-timestamps against a stub DOM, so the pages' own logic is tested.
// Run: node --test tests/tool-fixes.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const pageHtml = (page) =>
  fs.readFileSync(path.join(root, page, "index.html"), "utf8");

const inlineScript = (page) => {
  const scripts = [...pageHtml(page).matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1, `${page}: expected one inline script`);
  return scripts[0][1];
};

// Swallows every DOM call the scripts make while setting up.
const anything = () =>
  new Proxy(function () {}, {
    get: (target, key) =>
      key === Symbol.toPrimitive ? () => "" : key in target ? target[key] : anything(),
    set: () => true,
    apply: () => anything(),
  });

// Elements by id that remember what the page writes to them.
const elementStore = (initial = {}) => {
  const elements = { ...initial };
  return (id) => (elements[id] ??= { value: "", textContent: "", innerHTML: "" });
};

// ---- recipe-calc

// Returns what the page shows for `recipe`, without the <mark> highlighting.
const scaleRecipe = (recipe, from, to) => {
  const element = elementStore({
    recipe: { value: recipe },
    originalServings: { value: String(from) },
    desiredServings: { value: String(to) },
  });
  new Function(
    "document",
    "alert",
    `${inlineScript("recipe-calc")}\n;convertRecipe();`,
  )({ getElementById: element }, () => assert.fail("alert"));
  return element("output").innerHTML;
};
const plain = (html) => html.replace(/<\/?mark>/g, "");

const demoRecipe = pageHtml("recipe-calc")
  .match(/<textarea[^>]*>([\s\S]*?)<\/textarea/)[1]
  .replace(/&amp;/g, "&");

test("recipe-calc: the demo's ingredients scale, its steps do not", () => {
  const scaled = plain(scaleRecipe(demoRecipe, 4, 6));
  const steps = demoRecipe.slice(demoRecipe.indexOf("Instructions:"));
  assert.ok(steps.includes("375 degrees F"));
  assert.ok(scaled.endsWith(steps), "everything from Instructions: on is unchanged");
  assert.ok(scaled.includes("3.38 cups all-purpose flour"));
  assert.ok(scaled.includes("1.5 tsp baking soda"));
  assert.ok(scaled.includes("1.13 cup granulated sugar"));
  assert.ok(scaled.includes("3 large eggs"));
  assert.ok(scaled.includes("0.75 cup chopped walnuts"));
});

test("recipe-calc: steps headings stop the scaling, an ingredients heading resumes it", () => {
  for (const heading of ["Method", "DIRECTIONS:", "  Preparation: ", "Steps"]) {
    assert.equal(
      plain(scaleRecipe(`2 eggs\n${heading}\nBeat 2 minutes, add 2 eggs`, 1, 2)),
      `4 eggs\n${heading}\nBeat 2 minutes, add 2 eggs`,
    );
  }
  assert.equal(
    plain(scaleRecipe("Method:\nUse 2 pans\nIngredients:\n2 eggs", 1, 2)),
    "Method:\nUse 2 pans\nIngredients:\n4 eggs",
  );
  // Not a heading: the word inside an ingredient line
  assert.equal(
    plain(scaleRecipe("1 cake mix, prepared per package directions\n2 eggs", 1, 2)),
    "2 cake mix, prepared per package directions\n4 eggs",
  );
});

test("recipe-calc: list markers, temperatures and times are left alone", () => {
  assert.equal(plain(scaleRecipe("1. 2 cups flour\n2) 1 egg", 4, 6)), "1. 3 cups flour\n2) 1.5 egg");
  assert.equal(
    plain(scaleRecipe("1. Preheat oven to 375 degrees F\n8. Bake 9 to 11 minutes", 4, 6)),
    "1. Preheat oven to 375 degrees F\n8. Bake 9 to 11 minutes",
  );
  assert.equal(
    plain(scaleRecipe("2 cups milk, warmed to 40°C\nrest 10-15 min, then 1 hour", 1, 2)),
    "4 cups milk, warmed to 40°C\nrest 10-15 min, then 1 hour",
  );
});

test("recipe-calc: ranges scale at both ends", () => {
  assert.equal(plain(scaleRecipe("2-3 eggs", 4, 6)), "3-4.5 eggs");
  assert.equal(plain(scaleRecipe("2 – 3 eggs", 1, 2)), "4 – 6 eggs");
  assert.equal(plain(scaleRecipe("1 to 2 cups stock", 1, 2)), "2 to 4 cups stock");
  assert.equal(plain(scaleRecipe("1/2-1 tsp salt", 1, 2)), "1-2 tsp salt");
});

test("recipe-calc: decimal comma, decimal point, thousands comma", () => {
  assert.equal(plain(scaleRecipe("1,5 l milk", 4, 6)), "2,25 l milk");
  assert.equal(plain(scaleRecipe("0,125 l cream", 1, 2)), "0,25 l cream");
  assert.equal(plain(scaleRecipe("1.5 l milk", 4, 6)), "2.25 l milk");
  assert.equal(plain(scaleRecipe("1,500 g flour", 1, 2)), "3000 g flour");
  assert.equal(plain(scaleRecipe("2 1/2 cups flour", 1, 2)), "5 cups flour");
  // A sentence end is not a decimal point
  assert.equal(plain(scaleRecipe("Serves 2.", 1, 2)), "Serves 4.");
  assert.equal(plain(scaleRecipe("1 onion, 2 carrots", 1, 2)), "2 onion, 4 carrots");
});

test("recipe-calc: recipe text is escaped, only <mark> is added", () => {
  assert.equal(
    scaleRecipe('<img src=x onerror=alert(1)> 2 eggs & 1 "cup"', 1, 2),
    '&lt;img src=x onerror=alert(1)&gt; <mark>4</mark> eggs &amp; <mark>2</mark> "cup"',
  );
});

// ---- calibration-quiz

const calibrationQuiz = () => {
  const element = elementStore();
  const page = new Function(
    "document",
    "window",
    `${inlineScript("calibration-quiz")}
    ;return { cleanNumericInput, parseEstimate, answers: allQuestions.map((q) => q.answer), handleEstimateChange, setEstimates: (e) => { estimates = e; } };`,
  )({ getElementById: element }, anything());
  return { ...page, element };
};

test("calibration-quiz: typed estimates keep digits, separators and group spaces", () => {
  const { cleanNumericInput } = calibrationQuiz();
  assert.equal(cleanNumericInput("4.2"), "4.2");
  assert.equal(cleanNumericInput("4,2"), "4,2");
  assert.equal(cleanNumericInput("4."), "4.");
  assert.equal(cleanNumericInput("12,742"), "12,742");
  assert.equal(cleanNumericInput("12 742"), "12 742");
  assert.equal(cleanNumericInput("12\u2009742"), "12\u2009742");
  assert.equal(cleanNumericInput("-4a2km"), "42");
  assert.equal(cleanNumericInput(" "), "");
  assert.equal(cleanNumericInput(""), "");
});

test("calibration-quiz: a single separator with one or two digits is a decimal", () => {
  const { parseEstimate } = calibrationQuiz();
  assert.equal(parseEstimate("4,2"), 4.2);
  assert.equal(parseEstimate("4.2"), 4.2);
  assert.equal(parseEstimate("4.37"), 4.37);
  assert.equal(parseEstimate("4,37"), 4.37);
  assert.equal(parseEstimate("4."), 4);
  assert.equal(parseEstimate(".5"), 0.5);
  assert.equal(parseEstimate("1234,5"), 1234.5);
  assert.equal(parseEstimate("12742"), 12742);
  assert.ok(Number.isNaN(parseEstimate("")));
});

test("calibration-quiz: groups of three digits are thousands", () => {
  const { parseEstimate } = calibrationQuiz();
  assert.equal(parseEstimate("12,742"), 12742);
  assert.equal(parseEstimate("12.742"), 12742);
  assert.equal(parseEstimate("1,000,000"), 1000000);
  assert.equal(parseEstimate("1.000.000"), 1000000);
  assert.equal(parseEstimate("299,792,458"), 299792458);
  assert.equal(parseEstimate("12 742"), 12742);
  assert.equal(parseEstimate("12\u2009742"), 12742);
  assert.equal(parseEstimate("12\u202f742"), 12742);
  assert.equal(parseEstimate("1 000 000"), 1000000);
});

test("calibration-quiz: the ambiguous '4,200' counts as thousands", () => {
  const { parseEstimate, answers } = calibrationQuiz();
  assert.equal(parseEstimate("4,200"), 4200);
  assert.equal(parseEstimate("4.200"), 4200);
  // Safe because no answer has three decimals
  assert.ok(answers.length > 20);
  for (const answer of answers) assert.equal(Math.round(answer * 100) / 100, answer);
});

test("calibration-quiz: numbers that are not grouped stay decimals", () => {
  const { parseEstimate } = calibrationQuiz();
  assert.equal(parseEstimate("0.125"), 0.125);
  assert.equal(parseEstimate("0,125"), 0.125);
  assert.equal(parseEstimate("1234.567"), 1234.567);
  assert.equal(parseEstimate("4.2000"), 4.2);
  assert.equal(parseEstimate("1,234.56"), 1234.56);
  assert.equal(parseEstimate("1.234,56"), 1234.56);
  assert.equal(parseEstimate("1.2.3"), 1.23);
});

test("calibration-quiz: the low/high check compares decimals", () => {
  const { handleEstimateChange, setEstimates, element } = calibrationQuiz();
  const estimates = [{ low: "4.9", high: "" }];
  setEstimates(estimates);
  const type = (value) =>
    handleEstimateChange({ target: { value, dataset: { index: "0", bound: "high" } } });

  type("4.2");
  assert.equal(estimates[0].high, "4.2");
  assert.match(element("high-error-0").textContent, /greater than or equal/);
  assert.equal(element("submit-btn").disabled, true);

  type("5,1");
  assert.equal(estimates[0].high, "5,1");
  assert.equal(element("high-error-0").textContent, "");
  assert.equal(element("submit-btn").disabled, false);

  // 4,900 is 4900, above a low of 4.9; a low of 12,742 is above 9,999.5
  type("4,900");
  assert.equal(element("high-error-0").textContent, "");
  estimates[0].low = "12,742";
  type("9,999.5");
  assert.match(element("high-error-0").textContent, /greater than or equal/);
  type("12 743");
  assert.equal(element("high-error-0").textContent, "");
  assert.equal(element("submit-btn").disabled, false);
});

// ---- card-count

const cardCount = (nback = "2") => {
  const element = elementStore({ nback: { value: nback } });
  const page = new Function(
    "document",
    `${inlineScript("card-count")}
    ;return {
      generateHand,
      state: () => ({ currentIdx, showingPast, hands }),
      // What a click on the one button shown does
      click: () => {
        if (document.getElementById("buttons").innerHTML.includes("show answer")) {
          recallHidden = false;
          render();
        } else next();
      },
    };`,
  )({ getElementById: element });
  return { ...page, element };
};

test("card-count: a hand is eight different cards", () => {
  const { generateHand } = cardCount();
  for (let i = 0; i < 500; i++) {
    const hand = generateHand();
    assert.equal(hand.length, 8);
    assert.equal(new Set(hand.map((card) => card.value + card.suit)).size, 8);
    for (const card of hand) assert.ok(card.value && card.suit);
  }
});

test("card-count: clicking past the last hand starts a new round", () => {
  for (const nback of ["1", "2", "3"]) {
    const { click, state, element } = cardCount(nback);
    const firstRound = state().hands;
    let rounds = 0;
    for (let i = 0; i < 300; i++) {
      click();
      const { currentIdx, hands } = state();
      assert.ok(currentIdx < hands.length);
      assert.match(element("grid").innerHTML, /class="card/);
      if (currentIdx === 0 && i > 0 && !state().showingPast) rounds++;
    }
    assert.ok(rounds >= 2, `${nback}-back: several rounds played`);
    assert.notEqual(state().hands, firstRound);
  }
});

test("card-count: raising n-back while recalling does not break the page", () => {
  const { click, state, element } = cardCount("1");
  click(); // hand 2
  click(); // recall hand 1
  assert.equal(state().showingPast, true);
  element("nback").value = "3";
  click(); // show answer
  assert.equal(state().showingPast, false);
  assert.match(element("grid").innerHTML, /class="card "/);
  click(); // hand 3
  click(); // hand 4
  click(); // recall hand 1: hidden until asked for
  assert.equal(state().showingPast, true);
  assert.match(element("grid").innerHTML, /class="card hidden"/);
});

// ---- discord-timestamps

const DAY = 86400000;

// The preview text for a time `offset` ms from now.
const relativeTime = (offset) => {
  const now = new Date(2027, 0, 15, 12, 0, 0).getTime();
  const FixedDate = class extends Date {
    constructor(...args) {
      if (args.length === 0) super(now);
      else super(...args);
    }
  };
  const formats = new Function(
    "document",
    "navigator",
    "Date",
    "setInterval",
    `${inlineScript("discord-timestamps")}\n;return formats;`,
  )(anything(), anything(), FixedDate, () => {});
  return formats.find((format) => format.suffix === "R").formatter(new Date(now + offset));
};

test("discord-timestamps: no '0 years' just under a year away", () => {
  for (const days of [345, 350, 360, 362, 364, 365, 400, 547]) {
    assert.equal(relativeTime(days * DAY), "in a year");
    assert.equal(relativeTime(-days * DAY), "a year ago");
  }
  assert.equal(relativeTime(548 * DAY), "in 2 years");
  assert.equal(relativeTime(-3650 * DAY), "10 years ago");
});

test("discord-timestamps: relative time rounds the way Discord (moment.js) does", () => {
  const SECOND = 1000;
  const MINUTE = 60 * SECOND;
  const HOUR = 60 * MINUTE;
  assert.equal(relativeTime(10 * SECOND), "in a few seconds");
  assert.equal(relativeTime(-44 * SECOND), "a few seconds ago");
  assert.equal(relativeTime(45 * SECOND), "in a minute");
  assert.equal(relativeTime(89 * SECOND), "in a minute");
  assert.equal(relativeTime(90 * SECOND), "in 2 minutes");
  assert.equal(relativeTime(-44 * MINUTE), "44 minutes ago");
  assert.equal(relativeTime(45 * MINUTE), "in an hour");
  assert.equal(relativeTime(90 * MINUTE), "in 2 hours");
  assert.equal(relativeTime(21 * HOUR), "in 21 hours");
  assert.equal(relativeTime(22 * HOUR), "in a day");
  assert.equal(relativeTime(35 * HOUR), "in a day");
  assert.equal(relativeTime(36 * HOUR), "in 2 days");
  assert.equal(relativeTime(-25 * DAY), "25 days ago");
  assert.equal(relativeTime(26 * DAY), "in a month");
  assert.equal(relativeTime(45 * DAY), "in a month");
  assert.equal(relativeTime(46 * DAY), "in 2 months");
  assert.equal(relativeTime(-300 * DAY), "10 months ago");
  assert.equal(relativeTime(319 * DAY), "in 10 months");
});
