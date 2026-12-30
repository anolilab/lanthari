import { duplexPair } from "node:stream";
import { connect } from "node:tls";

/**
 * Whether this checker's default TLS ClientHello offers the hybrid group X25519MLKEM768 (code point 0x11EC, RFC 10024), and not only whether the TLS library knows the group: the
 * library's defaults decide what goes out, and an older OpenSSL knows nothing of it. The check makes a client handshake into an in-memory stream pair and reads the first bytes it writes,
 * the ClientHello, for the `supported_groups` extension (RFC 8446 section 4.2.7). No socket is opened and nothing leaves the process. A definite answer is read once. A ClientHello that
 * cannot be read, or one that does not come in a second, counts as "not offered" for that call: the rules then never say that the hybrid group was not negotiated, and the report carries a "not applicable" row
 * that makes the service keep an earlier finding about it open (`tls-group.ts`).
 */

const HANDSHAKE = 0x16;
const CLIENT_HELLO = 0x01;
const SUPPORTED_GROUPS = 0x000a;
const X25519_MLKEM768 = 0x11ec;
const READ_MS = 1000;

/** The group code points of the `supported_groups` extension of a ClientHello in a TLS record, or undefined when the bytes are no complete ClientHello record. */
const supportedGroupsOf = (record: Buffer): number[] | undefined => {
    if (record[0] !== HANDSHAKE || record.length < 5 || record.length < 5 + record.readUInt16BE(3) || record[5] !== CLIENT_HELLO) {
        return undefined;
    }

    // Handshake header (4), client version (2), random (32), then the session id, the cipher suites and the compression methods, each with its own length.
    let offset = 5 + 4 + 2 + 32;

    offset += 1 + (record[offset] ?? 0);
    offset += 2 + (record.readUInt16BE(offset) || 0);
    offset += 1 + (record[offset] ?? 0);

    if (offset + 2 > record.length) {
        return undefined;
    }

    const end = Math.min(offset + 2 + record.readUInt16BE(offset), record.length);

    for (offset += 2; offset + 4 <= end;) {
        const type = record.readUInt16BE(offset);
        const length = record.readUInt16BE(offset + 2);

        if (type === SUPPORTED_GROUPS) {
            const groups: number[] = [];

            for (let at = offset + 6; at + 2 <= offset + 4 + length && at + 2 <= end; at += 2) {
                groups.push(record.readUInt16BE(at));
            }

            return groups;
        }

        offset += 4 + length;
    }

    return [];
};

const readClientHello = async (): Promise<number[] | undefined> => {
    const [clientSide, serverSide] = duplexPair();
    const socket = connect({ socket: clientSide });
    let received = Buffer.alloc(0);

    socket.on("error", () => {});

    return new Promise((resolve) => {
        const finish = (groups: number[] | undefined): void => {
            clearTimeout(timer);
            socket.destroy();
            serverSide.destroy();
            resolve(groups);
        };
        const timer = setTimeout(() => {
            finish(undefined);
        }, READ_MS);

        serverSide.on("data", (chunk: Buffer) => {
            received = Buffer.concat([received, chunk]);

            const groups = supportedGroupsOf(received);

            if (groups !== undefined) {
                finish(groups);
            }
        });
    });
};

/** How long a read that failed is not tried again: every response waits for the answer, and a read that keeps timing out must not hold each of them for a second. */
const COOL_DOWN_MS = 30_000;

let known: boolean | undefined;
let failedAt: number | undefined;
let reading: Promise<boolean> | undefined;

const read = async (): Promise<boolean> => {
    const groups = await readClientHello().catch(() => undefined);

    if (groups === undefined) {
        failedAt = Date.now();

        return false;
    }

    known = groups.includes(X25519_MLKEM768);

    return known;
};

/**
 * True when the default ClientHello offers X25519MLKEM768. A definite answer (the ClientHello was read) is kept for the life of the process. A read that failed or timed out
 * answers false and is not kept: calls during the next `COOL_DOWN_MS` get false at once, and the first call after that reads again, with a second of its own. Calls that come
 * while a read is under way share it.
 */
const offersHybridGroup = async (): Promise<boolean> => {
    if (known !== undefined) {
        return known;
    }

    if (failedAt !== undefined && Date.now() - failedAt < COOL_DOWN_MS) {
        return false;
    }

    reading ??= read().finally(() => {
        reading = undefined;
    });

    return reading;
};

export { offersHybridGroup, supportedGroupsOf };
