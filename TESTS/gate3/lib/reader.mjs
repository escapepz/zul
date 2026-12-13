// The tail reader of a file that another process writes: the console file of the test
// server. Each read() returns the text written since the last call, and nothing when the
// file does not exist yet. The console file is size-limited and starts over when it is
// full: a file that got shorter than the offset, or that was missing, is read from its
// start again. A missing file has to start over too, because the next one may be longer
// than the offset before the next read comes.

import fs from "node:fs";

export function createTailReader(file) {
    let offset = 0;

    return {
        read() {
            let size;
            try {
                size = fs.statSync(file).size;
            } catch (error) {
                if (error.code === "ENOENT") {
                    offset = 0;
                    return "";
                }
                throw error;
            }
            if (size < offset) offset = 0;
            if (size === offset) return "";

            // The console is not UTF-8: one byte is one character.
            const buffer = Buffer.alloc(size - offset);
            let read = 0;
            try {
                const fd = fs.openSync(file, "r");
                try {
                    read = fs.readSync(fd, buffer, 0, buffer.length, offset);
                } finally {
                    fs.closeSync(fd);
                }
            } catch (error) {
                // Removed between the two calls: the next one starts over.
                if (error.code === "ENOENT") {
                    offset = 0;
                    return "";
                }
                throw error;
            }
            offset += read;
            return buffer.toString("latin1", 0, read);
        },
    };
}
