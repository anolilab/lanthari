import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Builds the public assistant bundle from `plugins/lanthari`: a deterministic zip with the plugin files under one
 * top-level folder, and the raw skill file beside it. The zip has stored entries and fixed timestamps, so the same
 * sources always give the same bytes; run it after changing the plugin or its manifests.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pluginDir = resolve(root, "plugins/lanthari");
const outputDir = resolve(root, "apps/service/public/downloads");
const VERSIONED = [
    "plugins/lanthari/plugin.json",
    "plugins/lanthari/.claude-plugin/plugin.json",
    "plugins/lanthari/.cursor-plugin/plugin.json",
    "plugins/lanthari/server.json",
    "gemini-extension.json",
];

const crcTable = (() => {
    const table = new Uint32Array(256);

    for (let index = 0; index < 256; index += 1) {
        let value = index;

        for (let bit = 0; bit < 8; bit += 1) {
            value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
        }

        table[index] = value >>> 0;
    }

    return table;
})();

const crc32 = (buffer) => {
    let crc = 0xffffffff;

    for (const byte of buffer) {
        crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    }

    return (crc ^ 0xffffffff) >>> 0;
};

const filesUnder = (directory, base = directory) => {
    const files = [];

    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name, "en"))) {
        const path = resolve(directory, entry.name);

        if (entry.isDirectory()) {
            files.push(...filesUnder(path, base));
        } else if (entry.isFile() && entry.name !== ".DS_Store") {
            files.push({ path, relative: relative(base, path).split(sep).join("/") });
        }
    }

    return files;
};

const zipOf = (entries) => {
    const locals = [];
    const centrals = [];
    let offset = 0;
    // 1980-01-01 00:00, the first DOS date: fixed, so the archive is reproducible.
    const time = 0;
    const date = 0x21;

    for (const entry of entries) {
        const name = Buffer.from(`lanthari/${entry.relative}`, "utf8");
        const data = readFileSync(entry.path);
        const crc = crc32(data);

        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(0x0800, 6);
        local.writeUInt16LE(0, 8);
        local.writeUInt16LE(time, 10);
        local.writeUInt16LE(date, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(data.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(name.length, 26);
        local.writeUInt16LE(0, 28);

        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(0x0800, 8);
        central.writeUInt16LE(0, 10);
        central.writeUInt16LE(time, 12);
        central.writeUInt16LE(date, 14);
        central.writeUInt32LE(crc, 16);
        central.writeUInt32LE(data.length, 20);
        central.writeUInt32LE(data.length, 24);
        central.writeUInt16LE(name.length, 28);
        central.writeUInt16LE(0, 30);
        central.writeUInt16LE(0, 32);
        central.writeUInt16LE(0, 34);
        central.writeUInt16LE(0, 36);
        central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
        central.writeUInt32LE(offset, 42);

        locals.push(local, name, data);
        centrals.push(central, name);
        offset += local.length + name.length + data.length;
    }

    const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(0, 4);
    end.writeUInt16LE(0, 6);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(centralSize, 12);
    end.writeUInt32LE(offset, 16);
    end.writeUInt16LE(0, 20);

    return Buffer.concat([...locals, ...centrals, end]);
};

const versionOf = () => {
    const versions = new Set(VERSIONED.map((path) => JSON.parse(readFileSync(resolve(root, path), "utf8")).version));

    if (versions.size !== 1) {
        throw new Error(`the plugin manifests do not share one version: ${[...versions].join(", ")}`);
    }

    const [version] = versions;

    if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) {
        throw new Error(`the plugin version is not a semantic version: ${String(version)}`);
    }

    return version;
};

const main = () => {
    const version = versionOf();

    mkdirSync(outputDir, { recursive: true });

    for (const entry of readdirSync(outputDir)) {
        if (/^lanthari-plugin-.*\.zip$/.test(entry)) {
            rmSync(resolve(outputDir, entry));
        }
    }

    const files = filesUnder(pluginDir);
    const zip = zipOf(files);
    const zipName = `lanthari-plugin-${version}.zip`;
    const skillPath = resolve(pluginDir, "skills/lanthari-work-plan/SKILL.md");
    const skillName = "lanthari-work-plan-SKILL.md";
    const digest = createHash("sha256").update(zip).digest("hex");

    writeFileSync(resolve(outputDir, zipName), zip);
    copyFileSync(skillPath, resolve(outputDir, skillName));
    writeFileSync(
        resolve(outputDir, "lanthari-plugin.json"),
        `${JSON.stringify({ files: files.map((entry) => `lanthari/${entry.relative}`), sha256: digest, skill: skillName, version, zip: zipName }, undefined, 2)}\n`,
    );
    console.log(`${relative(root, resolve(outputDir, zipName))}: ${files.length} files, ${zip.length} bytes, sha256 ${digest}`);
};

main();
