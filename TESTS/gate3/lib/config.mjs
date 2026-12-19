// The configuration of the Gate 3 harness. Every value comes from the first source that
// sets it: a flag, an environment variable, TESTS/gate3/local.config.json (local, ignored
// by git), then the default. A value that stops the run is a SetupError: run.mjs prints
// its message and exits with 2, after the lines of its details when it has any.

import fs from "node:fs";
import path from "node:path";

export class SetupError extends Error {
    /**
     * @param {string} message the one line run.mjs prints: `GATE3 setup error: <message>`
     * @param {string[]} details lines printed before that one: what a reader of stdout
     *   alone needs to see, as the last lines of the console of a server that did not start
     */
    constructor(message, details = []) {
        super(message);
        this.name = "SetupError";
        this.details = details;
    }
}

const BOOLEAN_FLAGS = {
    "--from-source": "fromSource",
    "--fresh": "fresh",
    "--list": "list",
    "--check": "check",
    "--strict-exit": "strictExit",
    "--verbose": "verbose",
};

const VALUE_FLAGS = {
    "--pzhome": "pzHome",
    "--outdir": "workshopOut",
    "--cachedir": "cacheDir",
    "--port": "port",
};

const DEFAULT_PORT = 16300;
// The game port is one higher, and 65535 is the last port there is.
const PORT_MIN = 1024;
const PORT_MAX = 65534;

/** The command line: the ids of the scenarios to run, and the flags. */
export function parseArgs(argv) {
    const flags = {
        filter: [],
        fromSource: false,
        fresh: false,
        list: false,
        check: false,
        strictExit: false,
        verbose: false,
        options: {},
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (Object.hasOwn(BOOLEAN_FLAGS, arg)) {
            flags[BOOLEAN_FLAGS[arg]] = true;
        } else if (Object.hasOwn(VALUE_FLAGS, arg)) {
            // The next token is the value, even when it starts with a dash: the check of
            // the value then says what is wrong with it.
            const value = argv[i + 1];
            if (value === undefined) {
                throw new SetupError(`missing value for flag: ${arg}`);
            }
            flags.options[VALUE_FLAGS[arg]] = value;
            i++;
        } else if (arg.startsWith("-")) {
            throw new SetupError(`unknown flag: ${arg}`);
        } else {
            flags.filter.push(arg);
        }
    }
    return flags;
}

// The first value that is set. A number (the port in the local file) is taken as text.
function first(...values) {
    for (const value of values) {
        if (typeof value === "number" && Number.isFinite(value)) return String(value);
        if (typeof value === "string" && value.trim() !== "") return value;
    }
    return null;
}

// The server runs with pzHome as its working directory, so a path has to be absolute. A
// relative one is relative to the working directory of the harness.
function absolute(value) {
    return value === null || path.isAbsolute(value) ? value : path.resolve(value);
}

function portNumber(value) {
    const number = Number(value);
    if (!Number.isInteger(number) || number < PORT_MIN || number > PORT_MAX) {
        throw new SetupError(`port must be ${PORT_MIN}-${PORT_MAX}, got ${value}`);
    }
    return number;
}

/** The two files of the game that the server needs (spec 7.5, step 1). */
export function requireGameFiles(pzHome) {
    if (!fs.existsSync(path.join(pzHome, "jre64", "bin", "java.exe"))) {
        throw new SetupError(`pzHome has no jre64/bin/java.exe: ${pzHome}`);
    }
    if (!fs.existsSync(path.join(pzHome, "projectzomboid.jar"))) {
        throw new SetupError(`pzHome has no projectzomboid.jar: ${pzHome}`);
    }
}

/**
 * Resolves the configuration and validates it.
 * @param {{ flags: object, env: object, repoRoot: string, localConfig?: object }} sources
 * @returns {object} the configuration of the run
 */
export function loadConfig({ flags, env, repoRoot, localConfig }) {
    const options = flags.options;
    const variables = env ?? {};
    const local = localConfig ?? {};

    const pzHome = absolute(first(options.pzHome, variables.PZ_HOME, local.pzHome));
    if (pzHome === null) {
        throw new SetupError(
            "pzHome is not set: pass --pzhome <dir>, set PZ_HOME, or put it in TESTS/gate3/local.config.json",
        );
    }
    requireGameFiles(pzHome);

    const workshopOut = absolute(first(options.workshopOut, variables.PZ_GATE3_OUTDIR, local.workshopOut));
    if (workshopOut === null && !flags.fromSource) {
        throw new SetupError(
            "workshopOut is not set: pass --outdir <dir>, set PZ_GATE3_OUTDIR, or use --from-source",
        );
    }

    const cacheDir = absolute(first(options.cacheDir, variables.PZ_GATE3_CACHEDIR, local.cacheDir));
    const port = portNumber(first(options.port, variables.PZ_GATE3_PORT, local.port, DEFAULT_PORT));

    return {
        pzHome,
        workshopOut,
        fromSource: flags.fromSource,
        fresh: flags.fresh,
        cacheDir: cacheDir ?? path.join(repoRoot, ".tmp", "gate3", "cache"),
        port,
        // The server peaked at 2.5 GB in the spike.
        javaArgs: ["-Xms512m", "-Xmx3072m"],
        filter: Array.from(flags.filter),
        list: flags.list,
        check: flags.check,
        strictExit: flags.strictExit,
        verbose: flags.verbose,
        repoRoot,
        serverName: "zul_gate3",
        adminUser: "admin",
    };
}
