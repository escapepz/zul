// Gate 3: the headless dedicated server of the game, once per scenario, with the built
// Workshop item. This file holds the command line, --list and --check; the run of the
// scenarios comes with the runner. A SetupError prints one line and exits with 2.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SetupError, loadConfig, parseArgs } from "./lib/config.mjs";
import {
    checkBuild,
    ensureOwnedCacheDir,
    requireFreshBuild,
    requireMirroredFolders,
} from "./lib/provision.mjs";
import { SCENARIOS, findScenario } from "./lib/scenarios.mjs";

// TESTS/gate3, then the root of the repository: two folders up.
const GATE_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(GATE_DIR, "..", "..");
const LOCAL_CONFIG = path.join(GATE_DIR, "local.config.json");

// The scenarios that the positional ids select: all of them when there is none.
function selectScenarios(filter) {
    if (filter.length === 0) return SCENARIOS;
    return filter.map((id) => {
        const scenario = findScenario(id);
        if (scenario === undefined) throw new SetupError(`unknown scenario: ${id}`);
        return scenario;
    });
}

// The local file holds the paths of the machine. It is not in git.
function readLocalConfig() {
    if (!fs.existsSync(LOCAL_CONFIG)) return {};
    let parsed;
    try {
        parsed = JSON.parse(fs.readFileSync(LOCAL_CONFIG, "utf8"));
    } catch (error) {
        throw new SetupError(`TESTS/gate3/local.config.json is not valid JSON: ${error.message}`);
    }
    const isObject = typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);
    if (!isObject) throw new SetupError("TESTS/gate3/local.config.json must hold a JSON object");
    return parsed;
}

// One line of the check: two spaces, the label in a column of 13 characters, the value.
function line(label, text) {
    console.log(`  ${label.padEnd(13)}${text}`);
}

// Everything a run needs before it starts a server, without starting one. The answer a
// run would give at each step is the answer here: a stale build or a folder a run copies
// that is not there ends the check with 2. The cache dir is touched only after that, as in
// a run.
function check(cfg, selected) {
    console.log("GATE3 check");
    line("pzHome:", `${cfg.pzHome} (java: ok, jar: ok)`);
    const { itemFolder, stale } = checkBuild(cfg);
    line("mods from:", itemFolder === null ? "source tree" : `built item ${itemFolder}`);
    let build = "not checked (--from-source)";
    if (itemFolder !== null) build = stale.length === 0 ? `ok (${stale.length} file(s) differ)` : "stale build";
    line("build:", build);
    requireFreshBuild(stale);
    requireMirroredFolders(cfg, itemFolder);
    ensureOwnedCacheDir(cfg.cacheDir);
    line("cacheDir:", cfg.cacheDir);
    line("port:", `${cfg.port} (game port ${cfg.port + 1})`);
    const ids = selected.map((scenario) => scenario.id).join(", ");
    line("scenarios:", `${SCENARIOS.length} defined, ${selected.length} selected: ${ids}`);
    console.log("GATE3 check: OK");
    return 0;
}

function main() {
    const flags = parseArgs(process.argv.slice(2));
    const selected = selectScenarios(flags.filter);
    // Listing the scenarios does not depend on the machine: it needs no configuration.
    if (flags.list) {
        for (const scenario of selected) console.log(`${scenario.id} — ${scenario.title}`);
        return 0;
    }
    const cfg = loadConfig({ flags, env: process.env, repoRoot: REPO, localConfig: readLocalConfig() });
    if (flags.check) return check(cfg, selected);
    console.log("GATE3 setup error: running the scenarios is not built yet: use --list or --check");
    return 2;
}

try {
    // Not process.exit(): it can cut off the lines that are still being written.
    process.exitCode = main();
} catch (error) {
    if (!(error instanceof SetupError)) throw error;
    console.log(`GATE3 setup error: ${error.message}`);
    process.exitCode = 2;
}
