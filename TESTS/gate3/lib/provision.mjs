import fs from "node:fs";
import path from "node:path";
import { SetupError, requireGameFiles } from "./config.mjs";

export const MARKER = ".gate3-home";
export const SERVER_NAME = "zul_gate3";

const MARKER_TEXT =
    "This folder belongs to the Gate 3 harness of ZUL (TESTS/gate3). It is safe to delete.\n";

const ITEM_FOLDER = ["Workshop", "gate3", "Contents", "mods"];
const ITEM_MODS = ["zul", "zul2"];
// The test mods come from the source tree, in the mods folder of the cache dir, which the
// server always reads (seen in every real run of 42.23.0).
const TEST_MODS = ["zul_test", "zul_test_dep"];
const GUARDED_PARTS = ["42/media", "common/media"];
const SANDBOX_ORDER = ["GlobalLogLevel", "IncludeMods", "ExcludeMods", "PrintHookMode"];

/** The sandbox file of the server: only the ZUL block, with what the scenario sets. */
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

/** The ini of the server, minimal: every real run of 42.23.0 started the server with it. */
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

function unreadable(file, error) {
    return new SetupError(`cannot read ${file}: ${error.code ?? error.message}`);
}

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

const DEV_REQUIRE = /^require=zul2_dev$/m;

// The test mods name require=zul2_dev: the development output of the build is the only one
// that holds them, and the framework there is zul2_dev. A mod.info that names another id, or
// none, is refused.
function devBoundModInfos(modFolder) {
    const found = [];
    for (const entry of fs.readdirSync(modFolder)) {
        const modInfo = path.join(modFolder, entry, "mod.info");
        if (!fs.existsSync(modInfo)) continue;
        const text = fs.readFileSync(modInfo, "utf8");
        if (DEV_REQUIRE.test(text)) found.push([modInfo, text]);
    }
    if (found.length === 0) {
        throw new SetupError(`mod.info does not name require=zul2_dev: ${modFolder}`);
    }
    return found;
}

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
 * The prerequisites that concern the build, then the list of the stale files (which a run
 * refuses on): a run and --check both need them.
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

/**
 * Every folder a run copies has to be there, and the mod.info of a test mod has to name
 * require=zul2_dev. A run and --check ask before anything is written.
 */
export function requireMirroredFolders(cfg, itemFolder) {
    for (const [source] of mirrorPlan(cfg, itemFolder)) {
        if (!isFolder(source)) throw new SetupError(`missing mod folder: ${source}`);
    }
    for (const id of TEST_MODS) {
        devBoundModInfos(path.join(cfg.repoRoot, id));
    }
}

// Without -gui and without -coop the engine writes server-console.txt and Logs/ into its
// cache dir (seen in the real runs of 42.23.0).
export function consoleFileOf(cacheDir) {
    return path.join(cacheDir, "server-console.txt");
}

export function logsDirOf(cacheDir) {
    return path.join(cacheDir, "Logs");
}

/**
 * Prepares the cache dir for one scenario. The checks on the game, the build and the source
 * folders come before the first write.
 * @returns {{ consoleFile: string, logsDir: string, saveDir: string }}
 */
export function provision(cfg, scenario) {
    requireGameFiles(cfg.pzHome);
    const { itemFolder, stale } = checkBuild(cfg);
    requireFreshBuild(stale);
    requireMirroredFolders(cfg, itemFolder);

    ensureOwnedCacheDir(cfg.cacheDir);
    for (const [source, destination] of mirrorPlan(cfg, itemFolder)) mirror(source, destination);
    // A run loads the framework from the main item, under zul2: the copy of a test mod says so.
    for (const id of TEST_MODS) {
        const modFolder = path.join(cfg.cacheDir, "mods", id);
        for (const [modInfo, text] of devBoundModInfos(modFolder)) {
            fs.writeFileSync(modInfo, text.replace(DEV_REQUIRE, "require=zul2"));
        }
    }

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
        // The engine reads map_sand.bin when it is there, after the sandbox file of the server,
        // so its values would win (SandboxOptions.load, SandboxOptions.java:1009-1036 of
        // 42.23.0): one that an earlier session left is removed first. A dedicated server never
        // writes the file: its only writer runs off a save, when an old zombies.ini is removed
        // (SandboxOptions.handleOldZombiesFile2, :774-788).
        remove(path.join(saveDir, "map_sand.bin"));
    }

    const logsDir = logsDirOf(cfg.cacheDir);
    if (fs.existsSync(logsDir)) {
        for (const name of fs.readdirSync(logsDir)) remove(path.join(logsDir, name));
    }
    const consoleFile = consoleFileOf(cfg.cacheDir);
    remove(consoleFile);

    return { consoleFile, logsDir, saveDir };
}
