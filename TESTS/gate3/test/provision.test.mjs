import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    MARKER,
    iniText,
    sandboxText,
    findItemFolder,
    changedFiles,
    ensureOwnedCacheDir,
    requireMirroredFolders,
} from "../lib/provision.mjs";
import { SetupError } from "../lib/config.mjs";

const TMP = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", ".tmp", "gate3", "unit");

function scratch(t, name) {
    const dir = path.join(TMP, `${name}-${process.pid}`);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
}

function write(file, text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
}

test("sandboxText keeps the lists on one line, quoted", () => {
    const text = sandboxText({
        GlobalLogLevel: 1,
        PrintHookMode: 2,
        IncludeMods: " OtherMod , ZUL_Shared ",
        ExcludeMods: "zul_shared",
    });
    assert.match(text, /^SandboxVars = \{$/m);
    assert.match(text, /^        GlobalLogLevel = 1,$/m);
    assert.match(text, /^        PrintHookMode = 2,$/m);
    assert.match(text, /^        IncludeMods = " OtherMod , ZUL_Shared ",$/m);
    assert.match(text, /^        ExcludeMods = "zul_shared",$/m);
});

test("iniText separates the mods with ; and gives the two ports different numbers", () => {
    const text = iniText(["zul2", "zul_test", "zul_test_dep"], 16300);
    assert.match(text, /^Mods=zul2;zul_test;zul_test_dep$/m);
    assert.match(text, /^PauseEmpty=false$/m);
    assert.match(text, /^Map=Muldraugh, KY$/m);
    assert.match(text, /^Public=false$/m);
    assert.match(text, /^Open=false$/m);
    assert.match(text, /^DefaultPort=16300$/m);
    assert.match(text, /^UDPPort=16301$/m);
});

test("findItemFolder finds the item by its content and skips ModTemplate", (t) => {
    const out = scratch(t, "out-one");
    write(path.join(out, "ModTemplate", "Contents", "mods", "x", "42", "mod.info"), "id=x\n");
    write(path.join(out, "ModTemplate", "Contents", "mods", "zul2", "42", "mod.info"), "id=zul2\n");
    write(path.join(out, "ZUL item", "Contents", "mods", "zul2", "42", "mod.info"), "id=zul2\n");
    assert.equal(findItemFolder(out), path.join(out, "ZUL item"));
});

test("findItemFolder refuses zero and two item folders", (t) => {
    const none = scratch(t, "out-none");
    assert.throws(() => findItemFolder(none), /no item folder with Contents\/mods\/zul2/);
    const two = scratch(t, "out-two");
    for (const name of ["old", "new"]) {
        write(path.join(two, name, "Contents", "mods", "zul2", "42", "mod.info"), "id=zul2\n");
    }
    assert.throws(
        () => findItemFolder(two),
        (error) =>
            /^two item folders hold Contents\/mods\/zul2: /.test(error.message) &&
            error.message.includes(path.join(two, "old")) &&
            error.message.includes(path.join(two, "new")),
    );
});

test("changedFiles reports a file whose bytes differ, also one that is not Lua", (t) => {
    const dir = scratch(t, "stale");
    const src = path.join(dir, "src");
    const built = path.join(dir, "built");
    for (const root of [src, built]) {
        write(path.join(root, "a.lua"), "same\n");
        write(path.join(root, "sandbox-options.txt"), "VERSION = 1,\n");
    }
    write(path.join(built, "sandbox-options.txt"), "VERSION = 1,\n-- old\n");
    assert.deepEqual(changedFiles(src, built), ["sandbox-options.txt"]);
});

test("changedFiles reports nothing for an identical copy, and a file the build lacks", (t) => {
    const dir = scratch(t, "same");
    const src = path.join(dir, "src");
    const built = path.join(dir, "built");
    write(path.join(src, "a.lua"), "x\n");
    write(path.join(built, "a.lua"), "x\n");
    assert.deepEqual(changedFiles(src, built), []);
    write(path.join(src, "b.lua"), "y\n");
    assert.deepEqual(changedFiles(src, built), ["b.lua"]);
});

test("changedFiles reports a file that only the build has, sorted with one that differs", (t) => {
    const dir = scratch(t, "extra");
    const src = path.join(dir, "src");
    const built = path.join(dir, "built");
    write(path.join(src, "a.lua"), "new\n");
    write(path.join(built, "a.lua"), "old\n");
    write(path.join(built, "deleted.lua"), "gone from the tree\n");
    assert.deepEqual(changedFiles(src, built), ["a.lua", "deleted.lua"]);
});

test("changedFiles reports a file of a sub-folder that only the build has, by its path", (t) => {
    const dir = scratch(t, "extra-deep");
    const src = path.join(dir, "src");
    const built = path.join(dir, "built");
    for (const root of [src, built]) {
        write(path.join(root, "lua", "shared", "keep.lua"), "same\n");
    }
    assert.deepEqual(changedFiles(src, built), []);
    write(path.join(built, "lua", "deleted.lua"), "gone from the tree\n");
    write(path.join(built, "lua", "shared", "deleted.lua"), "gone from the tree\n");
    assert.deepEqual(changedFiles(src, built), ["lua/deleted.lua", "lua/shared/deleted.lua"]);
});

test("changedFiles reports nothing for an empty folder that only the build has", (t) => {
    const dir = scratch(t, "extra-empty");
    const src = path.join(dir, "src");
    const built = path.join(dir, "built");
    write(path.join(src, "a.lua"), "x\n");
    write(path.join(built, "a.lua"), "x\n");
    fs.mkdirSync(path.join(built, "lua", "empty"), { recursive: true });
    assert.deepEqual(changedFiles(src, built), []);
});

test("changedFiles reports every file of the tree when the build folder is not there", (t) => {
    const dir = scratch(t, "no-build");
    const src = path.join(dir, "src");
    write(path.join(src, "lua", "a.lua"), "x\n");
    assert.deepEqual(changedFiles(src, path.join(dir, "built")), ["lua/a.lua"]);
});

test("changedFiles reports nothing for a name that differs only in case on a volume that ignores the case, and both names on one that tells them apart", (t) => {
    const dir = scratch(t, "case");
    const src = path.join(dir, "src");
    const built = path.join(dir, "built");
    write(path.join(src, "a.lua"), "x\n");
    write(path.join(built, "A.lua"), "x\n");
    // Does the volume tell the cases apart? Two files of one folder answer that: the second
    // write replaces the first where it does not.
    const probe = path.join(dir, "probe");
    write(path.join(probe, "x"), "");
    write(path.join(probe, "X"), "");
    const caseBlind = fs.readdirSync(probe).length === 1;
    assert.deepEqual(
        changedFiles(src, built),
        caseBlind ? [] : ["A.lua", "a.lua"],
        caseBlind
            ? "A.lua is the a.lua of the tree: the build is not stale"
            : "the build lacks a.lua and has A.lua: two files",
    );
});

test("ensureOwnedCacheDir marks a new folder and refuses one that is not ours", (t) => {
    const mine = path.join(scratch(t, "cache"), "mine");
    ensureOwnedCacheDir(mine);
    assert.ok(fs.existsSync(path.join(mine, MARKER)));
    ensureOwnedCacheDir(mine);
    const foreign = path.join(scratch(t, "foreign"), "dir");
    write(path.join(foreign, "keep.txt"), "x");
    assert.throws(() => ensureOwnedCacheDir(foreign), /is not empty and has no marker/);
    assert.ok(fs.existsSync(path.join(foreign, "keep.txt")));
});

test("ensureOwnedCacheDir refuses a junction as the cache dir, and marks nothing", (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate3-junction-"));
    const target = path.join(dir, "target");
    const link = path.join(dir, "link");
    try {
        fs.mkdirSync(target);
        try {
            fs.symlinkSync(target, link, "junction");
        } catch (error) {
            t.skip(`this machine cannot make a junction: ${error.code ?? error.message}`);
            return;
        }
        assert.throws(() => ensureOwnedCacheDir(link), SetupError);
        assert.equal(fs.existsSync(path.join(target, MARKER)), false);
    } finally {
        if (fs.lstatSync(link, { throwIfNoEntry: false }) !== undefined) fs.rmdirSync(link);
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test("requireMirroredFolders wants require=zul2_dev in the mod.info of each test mod, with either line ending", (t) => {
    const repoRoot = scratch(t, "dev-bound");
    for (const mod of ["zul", "zul2", "zul_test", "zul_test_dep"]) {
        write(path.join(repoRoot, mod, "42", "mod.info"), `id=${mod}\n`);
    }
    const cfg = { repoRoot, cacheDir: path.join(repoRoot, "cache"), fromSource: true };
    const dep = path.join(repoRoot, "zul_test_dep", "42", "mod.info");
    write(path.join(repoRoot, "zul_test", "42", "mod.info"), "id=zul_test\nrequire=zul2_dev\n");
    write(dep, "id=zul_test_dep\r\nrequire=zul2_dev\r\n");
    requireMirroredFolders(cfg, null);
    write(dep, "id=zul_test_dep\nrequire=zul2\n");
    assert.throws(() => requireMirroredFolders(cfg, null), /does not name require=zul2_dev/);
    write(dep, "id=zul_test_dep\n");
    assert.throws(() => requireMirroredFolders(cfg, null), /does not name require=zul2_dev/);
});

after(() => {
    try {
        fs.rmdirSync(TMP);
    } catch {}
});
