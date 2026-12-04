import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { state, calls, reset, sendCommand } from "./mocks/herdr.mjs";
import { find, ids, fire } from "./mocks/element.mjs";
import { ROOT, makeCx, drawn, layoutWith, space } from "./helpers.mjs";
import { readPatch, assertWellFormed, assembleAround } from "./patch-hunks.mjs";

const PATCH = join(ROOT, "tabs/fizzy-sheet-button.patch");
const patchText = readFileSync(PATCH, "utf8");
const { hunks: HUNKS } = readPatch(patchText);

const INVENTED = {
  inventedBeforeHunk: [
    [],
    [
      "const TAB_HEIGHT = 35;",
      "",
      "function shownPanel(panel, body) {",
      "  return panel && !panel.hidden ? body?.active ?? null : null;",
    ],
    [
      "    this.saved = { ...this.saved, [space]: value };",
      "  }",
      "",
      "  showPanel(value) {",
      "    if (value) {",
      `      run("layout.select", { stack: "panel-body", child: value });`,
      `      run("layout.show", { id: "panel" });`,
      "    } else {",
      `      run("layout.hide", { id: "panel" });`,
      "    }",
      "  }",
      "",
      "  choosePanel(space, value, cx) {",
      "    if (space) this.savePanel(space.id, value);",
    ],
    [
      "    if (previous === mode) return;",
      "  }",
      "",
      "  syncPanel(shown, _panel, _body, pages) {",
      "    this.synced = { space: shown?.id, enabled: pages };",
      "  }",
      "",
      "  render(cx) {",
      "    const t = theme(), space = spaces().find(s => s.active), root = layout(), w = window(), active = 0;",
      "    if (active !== this.selectedIndex) {",
    ],
    [
      "    const restore = 0, compact = false;",
      "    const left = 11, right = 12;",
    ],
    [
      "    const stop = (_event, context) => context.stop_propagation();",
      `    const button = (id, icon, _label, onPress) => div().id(id).child(icon).on_click(onPress).on_mouse_down("left", stop);`,
      "    const item = tab => {",
      "      return div().id(`tab-${tab.id}`).child(tab.name);",
    ],
    [
      `    return h_flex().id("sheet-tab-row").size_full()`,
      "      .children((space?.tabs ?? []).map(item))",
    ],
  ],
  inventedEnd: [
    `          .child(button("close-window", windowIcon("close"), "Close window", () => run("window.close"), !windows, captionSize)))));`,
    "  }",
    "}",
    "",
  ],
};
const STOCK = assembleAround(HUNKS, INVENTED, "old"), PATCHED = assembleAround(HUNKS, INVENTED, "new");

const SIDEBAR_STUB = `export const SIDEBAR = { id: "sidebar" }, DEFAULT_SIDEBAR_WIDTH = 268;
export const expanded = () => true, railWidth = () => 44, sidebarMode = () => "rail", sidebarWidthKey = () => "sidebar.width";
export const resizeSidebar = () => {}, rememberWidth = () => {}, toggleSidebar = () => {}, hideSidebar = () => {}, showSidebar = () => {};
export function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const found = findNode(child, id); if (found) return found; }
  return null;
}
`;

const tmp = mkdtempSync(join(tmpdir(), "sheet-tabs-patch-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
writeFileSync(join(tmp, "package.json"), `{ "type": "module" }\n`);
writeFileSync(join(tmp, "sidebar.js"), SIDEBAR_STUB);

const patch = (dir, args, input = patchText) => spawnSync("patch", [...args, "-p1", "-d", dir], { input, encoding: "utf8" });
const withClonePaths = (text, name) => text.replaceAll("mods/sheet-tabs/", `mods/${name}/`);

function stockCopy(name) {
  const dir = join(tmp, name);
  mkdirSync(dir);
  writeFileSync(join(dir, "main.js"), STOCK);
  return dir;
}

async function load(name, source) {
  const file = join(tmp, `${name}.mjs`);
  writeFileSync(file, source);
  return (await import(pathToFileURL(file).href)).default;
}
const SheetTabs = await load("sheet-tabs", PATCHED);

test("the sheet patch is well formed: one file, and hunks in order whose lines match their headers' counts", () => {
  assertWellFormed(patchText);
});

test("the sheet patch applies at fuzz 0 to a sheet tab bar with its old lines, leaves no .orig or .rej, and reverses byte for byte", () => {
  const dir = stockCopy("round-trip");
  assert.equal(patch(dir, ["--dry-run", "-N", "-F", "0"]).status, 0, "dry run");
  const r = patch(dir, ["-N", "-F", "0"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /offset|fuzz/i);
  assert.deepEqual(readdirSync(dir).filter(f => /\.(orig|rej)$/.test(f)), []);
  assert.equal(readFileSync(join(dir, "main.js"), "utf8"), PATCHED);
  assert.equal(patch(dir, ["-R", "-F", "0"]).status, 0, "reverse");
  assert.equal(readFileSync(join(dir, "main.js"), "utf8"), STOCK);
});

test("a second apply is refused and changes nothing; the reverse dry run tells it is in", () => {
  const dir = stockCopy("twice");
  patch(dir, ["-N", "-F", "0"]);
  assert.notEqual(patch(dir, ["--dry-run", "-N", "-F", "0"]).status, 0);
  assert.notEqual(patch(dir, ["-N", "-F", "0"]).status, 0);
  assert.equal(patch(dir, ["--dry-run", "-R", "-F", "0"]).status, 0);
  assert.equal(readFileSync(join(dir, "main.js"), "utf8"), PATCHED);
});

test("the sheet patch's lines name no asset of sheet-tabs itself, so a clone takes it as it is", () => {
  assert.equal(withClonePaths(patchText, "fizzy-tabs"), patchText);
});

test("the sheet patch names one asset, the kanban icon the fizzy mod ships, reads the shared fizzy.unread, and has one key-command loop", () => {
  const added = HUNKS.flatMap(hunk => hunk.added).join("\n");
  assert.deepEqual([...added.matchAll(/mods\/[\w-]+\/[\w.-]+/g)].map(m => m[0]), ["mods/fizzy/kanban.svg"]);
  assert.ok(existsSync(join(ROOT, "mods/fizzy/kanban.svg")));
  assert.deepEqual([...added.matchAll(/shared\("([^"]+)"\)/g)].map(m => m[1]).sort(), ["fizzy.unread", "workspace.panels"]);
  assert.equal((PATCHED.match(/await nextCommand\(\)/g) ?? []).length, 1, "one nextCommand() loop");
});

const WITH_FIZZY = ["files", "changes", "fizzy"];
function bar({ hidden = true, active = "files", children = WITH_FIZZY, shared = {}, spaces = [space("s1", "one", { active: true })] } = {}) {
  reset({ layout: layoutWith({ hidden, active, children }), shared, spaces });
  const cx = makeCx(), view = new SheetTabs();
  view.init(undefined, cx);
  return { view, cx, tree: () => drawn(view, cx) };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const ran = () => calls.run.map(([name, args]) => [name, args]);
const OPEN_FIZZY = [["layout.select", { stack: "panel-body", child: "fizzy" }], ["layout.show", { id: "panel" }]];
const HIDE = [["layout.hide", { id: "panel" }]];

test("on the sheet tab bar, a layout without a Fizzy page: no Fizzy button, and panel:fizzy does nothing", async () => {
  const b = bar({ children: ["files", "changes"] });
  assert.equal(find(b.tree(), "panel-fizzy"), null);
  sendCommand("panel:fizzy");
  await tick();
  assert.deepEqual(ran(), []);
});

test("on the sheet tab bar the Fizzy button comes after Files and Changes, before the window buttons, with the kanban icon and its name", () => {
  const b = bar();
  state.window = { ...state.window, platform: "linux", buttons: true };
  const tree = b.tree(), order = ids(tree).filter(id => /^panel-|^minimize$/.test(id));
  assert.deepEqual(order, ["panel-files", "panel-changes", "panel-fizzy", "minimize"]);
  const button = find(tree, "panel-fizzy");
  assert.equal(button.kids.find(k => k.kind === "svg").path, "mods/fizzy/kanban.svg");
  assert.ok(button.kids.some(k => k.kind === "text" && k.text === "Fizzy"));
  assert.equal(button.style.accessibility_label, "Fizzy");
});

test("on the sheet tab bar the unread dot shows while the shared fizzy.unread is above zero, in the accent color", () => {
  for (const [unread, dot] of [[undefined, false], [0, false], ["0", false], [3, true], ["2", true]]) {
    const found = find(bar({ shared: unread === undefined ? {} : { "fizzy.unread": unread } }).tree(), "panel-fizzy-dot");
    assert.equal(Boolean(found), dot, `fizzy.unread ${JSON.stringify(unread)}`);
    if (dot) assert.equal(found.style.bg, "accent");
  }
  const tree = bar({ shared: { "fizzy.unread": 5 } }).tree();
  assert.equal(find(tree, "panel-files-dot"), null, "Files and Changes never get a dot");
});

test("the sheet Fizzy button chooses its page for the space as Files and Changes do: shown on a hidden panel or behind another page, hidden when in front", () => {
  for (const [hidden, active, expected, saved] of [[true, "files", OPEN_FIZZY, "fizzy"], [false, "files", OPEN_FIZZY, "fizzy"], [false, "fizzy", HIDE, null]]) {
    const b = bar({ hidden, active });
    fire(find(b.tree(), "panel-fizzy"), "on_click", {}, b.cx);
    assert.deepEqual(ran(), expected, `hidden ${hidden}, ${active} in front`);
    assert.deepEqual(b.view.saved, { s1: saved }, "remembered for the space");
  }
});

test("the key command panel:<page> does what that page's button does on the sheet tab bar, reading the layout when the key comes", async () => {
  const b = bar();
  sendCommand("panel:fizzy");
  await tick();
  assert.deepEqual(ran(), OPEN_FIZZY);
  assert.deepEqual(b.view.saved, { s1: "fizzy" });
  calls.run.length = 0;
  state.layout = layoutWith({ hidden: false, active: "fizzy", children: WITH_FIZZY });
  sendCommand("Panel Fizzy");
  await tick();
  assert.deepEqual(ran(), HIDE);
  calls.run.length = 0;
  for (const command of ["panel:nowhere", "panel:", "other:tab", "PANEL:CHANGES"]) sendCommand(command);
  await tick();
  assert.deepEqual(ran(), [["layout.select", { stack: "panel-body", child: "changes" }], ["layout.show", { id: "panel" }]]);
  assert.ok(b.cx.notified >= 6, "each command ends with cx.notify");
});

test("the key command search:fizzy on the sheet tab bar shows the Fizzy page, never hiding it, and asks the Fizzy panel for its search; with no Fizzy page it does nothing", async () => {
  bar();
  state.layout = layoutWith({ hidden: false, active: "fizzy", children: WITH_FIZZY });
  sendCommand("search:fizzy");
  await tick();
  assert.deepEqual(ran(), OPEN_FIZZY, "already shown: shown again, not hidden");
  const [[key, request]] = calls.setShared;
  assert.equal(key, "fizzy.request");
  assert.deepEqual(request.op, { kind: "search" });
  assert.match(request.id, /^search-\d+$/);
  calls.run.length = 0; calls.setShared.length = 0;
  state.layout = layoutWith({ children: ["files", "changes"] });
  sendCommand("search:fizzy");
  await tick();
  assert.deepEqual([ran(), calls.setShared], [[], []]);
});

test("one loop on the sheet tab bar: a command whose run() throws does not end it", async () => {
  bar();
  state.runError = new Error("no such stack");
  sendCommand("panel:fizzy");
  await tick();
  state.runError = null;
  calls.run.length = 0;
  sendCommand("panel:fizzy");
  await tick();
  assert.deepEqual(ran(), OPEN_FIZZY);
  assert.equal(calls.nextCommand.length, 3, "one waiter at a time");
});

test("syncPanel on the sheet tab bar gets the pages it offers, so the space remembers Fizzy too; Fizzy only with a Fizzy page", () => {
  for (const children of [WITH_FIZZY, ["files", "changes"]]) {
    const b = bar({ children });
    b.tree();
    assert.deepEqual(b.view.synced, { space: "s1", enabled: children });
  }
});

test("on a narrow sheet tab row the Fizzy button counts in the room the page buttons take: names go first, then the buttons", () => {
  const shown = width => {
    const b = bar();
    b.view.rowWidth = width;
    const tree = b.tree(), fizzy = find(tree, "panel-fizzy");
    return fizzy ? (fizzy.kids.some(k => k.kind === "text" && k.text === "Fizzy") ? "named" : "icon") : "none";
  };
  assert.equal(shown(400), "named");
  assert.equal(shown(380), "icon", "Files and Changes alone would keep their names here");
  assert.equal(shown(260), "none", "and their icons here");
});
