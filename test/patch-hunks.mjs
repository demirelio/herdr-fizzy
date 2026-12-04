import assert from "node:assert/strict";

export function readPatch(text) {
  const [fileHeader, ...hunkTexts] = text.split(/^(?=@@ )/m);
  const hunks = hunkTexts.map(hunkText => {
    const [head, ...body] = hunkText.split("\n");
    if (body.at(-1) === "") body.pop();
    const [, oldStart, oldCount = "1", newStart, newCount = "1"] = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(head) ?? [];
    return {
      head, body, oldStart: Number(oldStart), oldCount: Number(oldCount), newStart: Number(newStart), newCount: Number(newCount),
      old: body.filter(l => l[0] !== "+").map(l => l.slice(1)),
      new: body.filter(l => l[0] !== "-").map(l => l.slice(1)),
      added: body.filter(l => l[0] === "+").map(l => l.slice(1)),
    };
  });
  return { fileHeader, hunks };
}

export function assertWellFormed(text) {
  const { fileHeader, hunks } = readPatch(text);
  assert.match(fileHeader, /^--- a\/main\.js\n\+\+\+ b\/main\.js\n$/);
  assert.ok(text.endsWith("\n"));
  assert.ok(hunks.length > 0);
  let shift = 0, end = 0;
  for (const hunk of hunks) {
    assert.ok(hunk.body.every(l => /^[ +-]/.test(l)), hunk.head);
    assert.equal(hunk.old.length, hunk.oldCount, hunk.head);
    assert.equal(hunk.new.length, hunk.newCount, hunk.head);
    assert.ok(hunk.oldStart > end, `${hunk.head} starts after the hunk before it`);
    assert.equal(hunk.newStart, hunk.oldStart + shift, hunk.head);
    shift += hunk.newCount - hunk.oldCount;
    end = hunk.oldStart + hunk.oldCount - 1;
  }
}

export function assembleAround(hunks, { inventedBeforeHunk, inventedEnd }, side) {
  assert.equal(hunks.length, inventedBeforeHunk.length, "invented code before each hunk of the patch");
  const lines = [];
  hunks.forEach((hunk, i) => {
    const invented = inventedBeforeHunk[i], room = (side === "old" ? hunk.oldStart : hunk.newStart) - 1 - lines.length;
    assert.ok(room >= invented.length, `the code before hunk ${i + 1} has ${invented.length} lines and the patch leaves room for ${room}`);
    lines.push(...Array(room - invented.length).fill(""), ...invented, ...hunk[side]);
  });
  return [...lines, ...inventedEnd].join("\n");
}
