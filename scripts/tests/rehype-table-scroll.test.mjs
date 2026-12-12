import assert from "node:assert/strict";
import test from "node:test";

import rehypeTableScroll from "../../src/utils/rehypeTableScroll.ts";

test("wraps top-level and nested table nodes in div.table-scroll with tabindex", () => {
  const tree = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "table",
        properties: {},
        children: [
          { type: "element", tagName: "tbody", properties: {}, children: [] },
        ],
      },
      {
        type: "element",
        tagName: "section",
        properties: {},
        children: [
          {
            type: "element",
            tagName: "table",
            properties: {},
            children: [],
          },
        ],
      },
    ],
  };

  rehypeTableScroll()(tree);

  assert.equal(tree.children[0].tagName, "div");
  assert.deepEqual(tree.children[0].properties, {
    className: ["table-scroll"],
    role: "region",
    ariaLabel: "スクロール可能な表",
    tabIndex: 0,
  });
  assert.equal(tree.children[0].children[0].tagName, "table");

  const nestedSection = tree.children[1];
  assert.equal(nestedSection.children[0].tagName, "div");
  assert.deepEqual(nestedSection.children[0].properties, {
    className: ["table-scroll"],
    role: "region",
    ariaLabel: "スクロール可能な表",
    tabIndex: 0,
  });
  assert.equal(nestedSection.children[0].children[0].tagName, "table");
});

test("does not double-wrap tables already inside div.table-scroll", () => {
  const tree = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "div",
        properties: { className: ["table-scroll"], tabIndex: 0 },
        children: [
          {
            type: "element",
            tagName: "table",
            properties: {},
            children: [],
          },
        ],
      },
    ],
  };

  rehypeTableScroll()(tree);

  assert.equal(tree.children[0].tagName, "div");
  assert.equal(tree.children[0].children[0].tagName, "table");
});

test("does not double-wrap tables inside overflow-x-auto containers", () => {
  const tree = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "div",
        properties: { className: ["overflow-x-auto"] },
        children: [
          {
            type: "element",
            tagName: "table",
            properties: {},
            children: [],
          },
        ],
      },
      {
        type: "element",
        tagName: "div",
        properties: { className: "my-4 overflow-x-auto" },
        children: [
          {
            type: "element",
            tagName: "table",
            properties: {},
            children: [],
          },
        ],
      },
    ],
  };

  rehypeTableScroll()(tree);

  assert.equal(tree.children[0].children[0].tagName, "table");
  assert.equal(tree.children[1].children[0].tagName, "table");
});

test("leaves tables inside MDX ResponsiveTable wrapper untouched", () => {
  const tree = {
    type: "root",
    children: [
      {
        type: "mdxJsxFlowElement",
        name: "ResponsiveTable",
        attributes: [],
        children: [
          {
            type: "element",
            tagName: "table",
            properties: {},
            children: [],
          },
        ],
      },
    ],
  };

  rehypeTableScroll()(tree);

  assert.equal(tree.children[0].type, "mdxJsxFlowElement");
  assert.equal(tree.children[0].children[0].tagName, "table");
});

test("leaves non-table elements untouched", () => {
  const paragraph = {
    type: "element",
    tagName: "p",
    properties: {},
    children: [{ type: "text", value: "hello" }],
  };
  const tree = {
    type: "root",
    children: [paragraph],
  };

  rehypeTableScroll()(tree);

  assert.equal(tree.children.length, 1);
  assert.equal(tree.children[0], paragraph);
});

test("uses English aria-label for translation source paths", () => {
  const tree = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "table",
        properties: {},
        children: [],
      },
    ],
  };

  rehypeTableScroll()(tree, {
    path: "/repo/src/content/translations/2026/09/22/harness-engineering.md",
  });

  assert.equal(tree.children[0].properties.ariaLabel, "Scrollable table");
});

test("uses English aria-label when frontmatter lang is en", () => {
  const tree = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "table",
        properties: {},
        children: [],
      },
    ],
  };

  rehypeTableScroll()(tree, {
    data: { astro: { frontmatter: { lang: "en" } } },
  });

  assert.equal(tree.children[0].properties.ariaLabel, "Scrollable table");
});

test("keeps Japanese aria-label for Japanese post source paths", () => {
  const tree = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "table",
        properties: {},
        children: [],
      },
    ],
  };

  rehypeTableScroll()(tree, {
    path: "/repo/src/content/posts/2026/09/22/harness-engineering.md",
  });

  assert.equal(tree.children[0].properties.ariaLabel, "スクロール可能な表");
});
