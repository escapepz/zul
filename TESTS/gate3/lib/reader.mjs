// The console file starts over when it is full: LimitSizeFileOutputStream.ensureCapacity
// (42.23.0) opens it again with append = false over maxKilobytes * 1024. A file that is
// missing, or shorter than the offset, is therefore read from its start again.
// The reset on a missing file is for what comes next: the new file may be longer than the
// offset by the next read, and its first lines would be skipped.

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

            // The console file is not UTF-8, one byte is one character (seen in the real runs of
            // 42.23.0).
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
