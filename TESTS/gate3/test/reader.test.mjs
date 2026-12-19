import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createTailReader } from "../lib/reader.mjs";

const TMP = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", ".tmp", "gate3", "unit");

function scratch(t) {
    const dir = path.join(TMP, `${process.pid}-${randomUUID()}`);
    fs.mkdirSync(dir, { recursive: true });
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return path.join(dir, "server-console.txt");
}

test("returns an empty string while the file does not exist", (t) => {
    assert.equal(createTailReader(scratch(t)).read(), "");
});

test("returns only the text written since the last call", (t) => {
    const file = scratch(t);
    const reader = createTailReader(file);
    fs.appendFileSync(file, "a\n");
    assert.equal(reader.read(), "a\n");
    assert.equal(reader.read(), "");
    fs.appendFileSync(file, "b\n");
    assert.equal(reader.read(), "b\n");
});

test("starts over when the file gets shorter", (t) => {
    const file = scratch(t);
    const reader = createTailReader(file);
    fs.appendFileSync(file, "0123456789");
    reader.read();
    fs.writeFileSync(file, "new");
    assert.equal(reader.read(), "new");
});

test("starts over when the file was deleted and written again, longer", (t) => {
    const file = scratch(t);
    const reader = createTailReader(file);
    fs.writeFileSync(file, "0123456789");
    assert.equal(reader.read(), "0123456789");
    fs.rmSync(file);
    assert.equal(reader.read(), "");
    fs.writeFileSync(file, "0123456789abcdefghijklmnopqrstuvwxyz");
    assert.equal(reader.read(), "0123456789abcdefghijklmnopqrstuvwxyz");
});

// The folder of the scratch files goes when the last test file is done with it.
after(() => {
    try {
        fs.rmdirSync(TMP);
    } catch {
        // Another test file still has its scratch files in it, or it is gone already.
    }
});
