// Everything the test server needs in its cache dir before one scenario starts (spec 7.5,
// steps 1 to 7). The harness writes only inside the cache dir: it cleans a folder only
// when the marker is there, and it never deletes, copies or writes through a link.

import fs from "node:fs";
import path from "node:path";
import { SetupError, requireGameFiles } from "./config.mjs";

export const MARKER = ".gate3-home";
export const SERVER_NAME = "zul_gate3";

const MARKER_TEXT =
    "This folder belongs to the Gate 3 harness of ZUL (TESTS/gate3). It is safe to delete.\n";

// The staged item of the cache dir (spec 7.4).
const ITEM_FOLDER = ["Workshop", "gate3", "Contents", "mods"];
const ITEM_MODS = ["zul", "zul2"];
// The test mods come from the source tree, in the mods folder the server always reads.
const TEST_MODS = ["zul_test", "zul_test_dep"];
// The two folders of zul2 that the stale-build guard compares (spec 7.5, step 2).
const GUARDED_PARTS = ["42/media", "common/media"];
// The options of the ZUL block, in the order of spec 7.6. Any other option comes after them.
const SANDBOX_ORDER = ["GlobalLogLevel", "IncludeMods", "ExcludeMods", "PrintHookMode"];

/** The sandbox file of the server (spec 7.6): only the ZUL block, with what the scenario sets. */
export function sandboxText(sandbox = {}) {
    const keys = Object.keys(sandbox);
    const ordered = [
        ...SANDBOX_ORDER.filter((key) => keys.includes(key)),
        ...keys.filter((key) => !SANDBOX_ORDER.includes(key)),
    ];
    const lines = ["SandboxVars = {", "    ZUL = {"];
    for (const option of ordered) {
        const value = sandbox[option];
        if (value === undefined || value === null) continue;
        lines.push(`        ${option} = ${typeof value === "string" ? `"${value}"` : value},`);
    }
    lines.push("    },", "}");
    return lines.join("\n") + "\n";
}

/** The ini of the server (spec 7.6), minimal: the engine keeps its defaults for the rest. */
export function iniText(mods, port) {
    return [
        "PauseEmpty=false",
        `Mods=${mods.join(";")}`,
        "Map=Muldraugh, KY",
        "Public=false",
        "Open=false",
        `DefaultPort=${port}`,
        `UDPPort=${port + 1}`,
        "",
    ].join("\n");
}

/**
 * The item folder in the pzstudio output dir, found by its content and not by its name.
 * @returns {string} the only subfolder other than ModTemplate that has Contents/mods/zul2
 */
export function findItemFolder(workshopOut) {
    let entries;
    try {
        entries = fs.readdirSync(workshopOut);
    } catch {
        entries = [];
    }
    const found = entries
        .filter((name) => name.toLowerCase() !== "modtemplate")
        .map((name) => path.join(workshopOut, name))
        .filter((folder) => fs.existsSync(path.join(folder, "Contents", "mods", "zul2", "42", "mod.info")))
        .sort();
    if (found.length === 0) {
        throw new SetupError(`no item folder with Contents/mods/zul2 under ${workshopOut}`);
    }
    if (found.length > 1) {
        throw new SetupError(`two item folders hold Contents/mods/zul2: ${found.join(", ")}`);
    }
    return found[0];
}

// A read error is a setup error, with the reason as the system names it.
function unreadable(file, error) {
    return new SetupError(`cannot read ${file}: ${error.code ?? error.message}`);
}

// Every file under dir, as a relative path with slashes.
function listFiles(dir, base, out) {
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (error) {
        throw unreadable(dir, error);
    }
    for (const entry of entries) {
        const relative = base === "" ? entry.name : `${base}/${entry.name}`;
        if (entry.isDirectory()) {
            listFiles(path.join(dir, entry.name), relative, out);
        } else {
            out.push(relative);
        }
    }
}

function sizeOf(file) {
    try {
        return fs.statSync(file).size;
    } catch (error) {
        throw unreadable(file, error);
    }
}

function bytesOf(file) {
    try {
        return fs.readFileSync(file);
    } catch (error) {
        throw unreadable(file, error);
    }
}

// True when both paths are files with the same bytes. False when the build lacks the file:
// that is a stale build, not an error of the harness. Any other read error is one.
function sameBytes(source, built) {
    let stat;
    try {
        stat = fs.statSync(built);
    } catch (error) {
        if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
        throw unreadable(built, error);
    }
    if (!stat.isFile()) return false;
    if (stat.size !== sizeOf(source)) return false;
    return bytesOf(source).equals(bytesOf(built));
}

/**
 * The files that make the built copy differ from the source tree: a file of the tree that
 * the build does not have or has with other bytes, and a file of the build that the tree
 * does not have. The second kind is left by a build that did not clean first, and a run
 * would test it.
 * @returns {string[]} relative paths with slashes, sorted
 */
export function changedFiles(sourceDir, builtDir) {
    const files = [];
    listFiles(sourceDir, "", files);
    const changed = files.filter((relative) => {
        return !sameBytes(path.join(sourceDir, relative), path.join(builtDir, relative));
    });
    // A build folder that is not there, or is not a folder, has no file of its own: the
    // files above already say that the build is stale.
    const built = [];
    if (fs.existsSync(builtDir) && fs.statSync(builtDir).isDirectory()) {
        listFiles(builtDir, "", built);
    }
    const inTree = new Set(files);
    for (const relative of built) {
        // A name that differs from one of the tree only in case is that file on a volume
        // that ignores the case (NTFS): the first loop found its bytes in the build. The
        // tree has the name too, as the lookup here finds. On a volume that tells the cases
        // apart it does not, and the file is reported, as the first loop reported the one of
        // the tree.
        if (!inTree.has(relative) && !fs.existsSync(path.join(sourceDir, relative))) {
            changed.push(relative);
        }
    }
    return changed.sort();
}

// The cache dir itself has to be a real folder: the harness cleans it, and the marker would
// be written through a link into the folder it leads to. Only the cache dir is looked at:
// refuseLink would walk up from it as far as the root while no folder holds the marker.
function refuseLinkedCacheDir(cacheDir) {
    const stat = fs.lstatSync(cacheDir, { throwIfNoEntry: false });
    if (stat !== undefined && stat.isSymbolicLink()) {
        throw new SetupError(
            `${cacheDir} is a symbolic link or a junction; refusing to use it as the cache dir`,
        );
    }
}

/**
 * Makes sure the cache dir is ours. A symbolic link or a junction is refused before anything
 * is written. A new or an empty folder gets the marker. A folder that is not empty and has no
 * marker is left alone: it is not ours to clean.
 */
export function ensureOwnedCacheDir(cacheDir) {
    refuseLinkedCacheDir(cacheDir);
    const marker = path.join(cacheDir, MARKER);
    let stat = null;
    try {
        stat = fs.statSync(cacheDir);
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
    }
    if (stat === null) {
        fs.mkdirSync(cacheDir, { recursive: true });
    } else if (!stat.isDirectory()) {
        throw new SetupError(`${cacheDir} exists and is not a folder`);
    } else if (!fs.existsSync(marker) && fs.readdirSync(cacheDir).length > 0) {
        throw new SetupError(`${cacheDir} is not empty and has no marker; refusing to clean it`);
    }
    if (!fs.existsSync(marker)) fs.writeFileSync(marker, MARKER_TEXT);
}

// A delete, a copy or a write through a link would reach outside the cache dir. So every
// folder that exists between the target and the cache dir has to be a real folder, the
// cache dir included. The link is checked before the marker: a link that leads to another
// marked folder is refused too. What is above the cache dir is not ours to judge.
function refuseLink(target) {
    let dir = target;
    for (;;) {
        const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
        if (stat !== undefined && stat.isSymbolicLink()) {
            throw new SetupError(`refusing to replace a link: ${target}`);
        }
        if (fs.existsSync(path.join(dir, MARKER))) return;
        const parent = path.dirname(dir);
        if (parent === dir) return;
        dir = parent;
    }
}

// The only way the harness deletes something.
function remove(target) {
    refuseLink(target);
    fs.rmSync(target, { recursive: true, force: true });
}

/**
 * Replaces dst with a copy of src. Refuses when dst, or a folder of its path down from
 * the cache dir, is a symbolic link or a junction.
 */
export function mirror(src, dst) {
    remove(dst);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.cpSync(src, dst, { recursive: true });
}

// The files that differ between the source tree and the built copy, in the two guarded
// folders of zul2.
function staleFiles(repoRoot, itemFolder) {
    const stale = [];
    for (const part of GUARDED_PARTS) {
        const inside = part.split("/");
        const source = path.join(repoRoot, "zul2", ...inside);
        const built = path.join(itemFolder, "Contents", "mods", "zul2", ...inside);
        for (const relative of changedFiles(source, built)) stale.push(`zul2/${part}/${relative}`);
    }
    return stale;
}

/**
 * Steps 1 and 2 of spec 7.5, as a run and --check both need them: the prerequisites
 * that concern the build, then the list of the stale files (which a run refuses on).
 * @returns {{ itemFolder: string | null, stale: string[] }} itemFolder is null under --from-source
 */
export function checkBuild(cfg) {
    if (cfg.fromSource) return { itemFolder: null, stale: [] };
    const itemFolder = findItemFolder(cfg.workshopOut);
    const modInfo = path.join(itemFolder, "Contents", "mods", "zul2", "42", "mod.info");
    if (!/^\s*id\s*=\s*zul2\s*$/im.test(fs.readFileSync(modInfo, "utf8"))) {
        throw new SetupError(`Contents/mods/zul2/42/mod.info does not name id=zul2: ${itemFolder}`);
    }
    return { itemFolder, stale: staleFiles(cfg.repoRoot, itemFolder) };
}

/** The stale-build guard: a run ends here, before any server starts. */
export function requireFreshBuild(stale) {
    if (stale.length > 0) {
        throw new SetupError(
            `stale build: ${stale.length} file(s) differ from the source tree, first: ${stale[0]}`,
        );
    }
}

// What a run copies into the cache dir: the source and the destination of each folder. The
// item comes from the source tree under --from-source, else from the built item.
function mirrorPlan(cfg, itemFolder) {
    const itemSource = cfg.fromSource ? cfg.repoRoot : path.join(itemFolder, "Contents", "mods");
    return [
        ...ITEM_MODS.map((id) => [path.join(itemSource, id), path.join(cfg.cacheDir, ...ITEM_FOLDER, id)]),
        ...TEST_MODS.map((id) => [path.join(cfg.repoRoot, id), path.join(cfg.cacheDir, "mods", id)]),
    ];
}

function isFolder(folder) {
    try {
        return fs.statSync(folder).isDirectory();
    } catch (error) {
        if (error.code === "ENOENT") return false;
        throw unreadable(folder, error);
    }
}

/** Every folder a run copies has to be there. A run and --check ask before anything is written. */
export function requireMirroredFolders(cfg, itemFolder) {
    for (const [source] of mirrorPlan(cfg, itemFolder)) {
        if (!isFolder(source)) throw new SetupError(`missing mod folder: ${source}`);
    }
}

/**
 * Prepares the cache dir for one scenario: spec 7.5, steps 1 to 7. Everything that can
 * stop a run is checked before the first write.
 * @returns {{ consoleFile: string, logsDir: string, saveDir: string }}
 */
export function provision(cfg, scenario) {
    requireGameFiles(cfg.pzHome);
    const { itemFolder, stale } = checkBuild(cfg);
    requireFreshBuild(stale);
    requireMirroredFolders(cfg, itemFolder);

    ensureOwnedCacheDir(cfg.cacheDir);
    for (const [source, destination] of mirrorPlan(cfg, itemFolder)) mirror(source, destination);

    // The only writes that are neither a delete nor a copy: guarded like the others.
    const serverDir = path.join(cfg.cacheDir, "Server");
    refuseLink(serverDir);
    fs.mkdirSync(serverDir, { recursive: true });
    fs.writeFileSync(path.join(serverDir, `${SERVER_NAME}.ini`), iniText(scenario.mods, cfg.port));
    fs.writeFileSync(
        path.join(serverDir, `${SERVER_NAME}_SandboxVars.lua`),
        sandboxText(scenario.sandbox),
    );

    const saveDir = path.join(cfg.cacheDir, "Saves", "Multiplayer", SERVER_NAME);
    if (cfg.fresh) {
        remove(saveDir);
    } else {
        // A plain session does not write map_sand.bin; its values would win over the sandbox file.
        remove(path.join(saveDir, "map_sand.bin"));
    }

    const logsDir = path.join(cfg.cacheDir, "Logs");
    if (fs.existsSync(logsDir)) {
        for (const name of fs.readdirSync(logsDir)) remove(path.join(logsDir, name));
    }
    const consoleFile = path.join(cfg.cacheDir, "server-console.txt");
    remove(consoleFile);

    return { consoleFile, logsDir, saveDir };
}
