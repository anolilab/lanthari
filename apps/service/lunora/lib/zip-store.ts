/**
 * A minimal ZIP writer with stored (uncompressed) entries only, for the evidence package. UTF-8 names, no data descriptor,
 * no encryption. The structure is the one every unzip tool reads: local headers, central directory and end record.
 */

interface ZipFile {
    bytes: Uint8Array;
    date: Date;
    name: string;
}

const CRC_TABLE = (() => {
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

export const crc32 = (bytes: Uint8Array): number => {
    let crc = 0xff_ff_ff_ff;

    for (const byte of bytes) {
        crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
    }

    return (crc ^ 0xff_ff_ff_ff) >>> 0;
};

const dosTime = (date: Date): { date: number; time: number } => {
    const year = Math.max(1980, date.getFullYear());

    return {
        date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
        time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    };
};

interface CentralEntry {
    crc: number;
    name: Uint8Array;
    offset: number;
    size: number;
    stamp: { date: number; time: number };
}

export const zipStore = (files: ReadonlyArray<ZipFile>): Uint8Array => {
    const encoder = new TextEncoder();
    const chunks: Uint8Array[] = [];
    const central: CentralEntry[] = [];
    let offset = 0;

    const push = (bytes: Uint8Array): void => {
        chunks.push(bytes);
        offset += bytes.length;
    };

    for (const file of files) {
        const name = encoder.encode(file.name);
        const stamp = dosTime(file.date);
        const header = new Uint8Array(30 + name.length);
        const view = new DataView(header.buffer);

        view.setUint32(0, 0x04_03_4b_50, true);
        view.setUint16(4, 20, true);
        view.setUint16(6, 0x08_00, true);
        view.setUint16(8, 0, true);
        view.setUint16(10, stamp.time, true);
        view.setUint16(12, stamp.date, true);
        view.setUint32(14, crc32(file.bytes), true);
        view.setUint32(18, file.bytes.length, true);
        view.setUint32(22, file.bytes.length, true);
        view.setUint16(26, name.length, true);
        view.setUint16(28, 0, true);
        header.set(name, 30);
        central.push({ crc: crc32(file.bytes), name, offset, size: file.bytes.length, stamp });
        push(header);
        push(file.bytes);
    }

    const directoryOffset = offset;

    for (const entry of central) {
        const header = new Uint8Array(46 + entry.name.length);
        const view = new DataView(header.buffer);

        view.setUint32(0, 0x02_01_4b_50, true);
        view.setUint16(4, 20, true);
        view.setUint16(6, 20, true);
        view.setUint16(8, 0x08_00, true);
        view.setUint16(10, 0, true);
        view.setUint16(12, entry.stamp.time, true);
        view.setUint16(14, entry.stamp.date, true);
        view.setUint32(16, entry.crc, true);
        view.setUint32(20, entry.size, true);
        view.setUint32(24, entry.size, true);
        view.setUint16(28, entry.name.length, true);
        view.setUint16(30, 0, true);
        view.setUint16(32, 0, true);
        view.setUint16(34, 0, true);
        view.setUint16(36, 0, true);
        view.setUint32(38, 0, true);
        view.setUint32(42, entry.offset, true);
        header.set(entry.name, 46);
        push(header);
    }

    const directorySize = offset - directoryOffset;
    const end = new Uint8Array(22);
    const view = new DataView(end.buffer);

    view.setUint32(0, 0x06_05_4b_50, true);
    view.setUint16(4, 0, true);
    view.setUint16(6, 0, true);
    view.setUint16(8, central.length, true);
    view.setUint16(10, central.length, true);
    view.setUint32(12, directorySize, true);
    view.setUint32(16, directoryOffset, true);
    view.setUint16(20, 0, true);
    push(end);

    const result = new Uint8Array(offset);
    let at = 0;

    for (const chunk of chunks) {
        result.set(chunk, at);
        at += chunk.length;
    }

    return result;
};
