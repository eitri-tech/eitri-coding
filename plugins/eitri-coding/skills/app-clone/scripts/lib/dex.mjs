// The string and type tables of a DEX file (classes*.dex): every literal the app's Java/Kotlin code holds —
// URLs, hosts, keys, route names — and every class name (which SDKs it ships). Reading tables, not code:
// no decompilation happens here.

function uleb128(buf, p) {
    let result = 0
    let shift = 0
    for (;;) {
        const b = buf[p++]
        result |= (b & 0x7f) << shift
        if (b < 0x80) return [result >>> 0, p]
        shift += 7
    }
}

/** @returns {{ strings: string[], types: string[] }} */
export function readDex(buf) {
    if (buf.toString("latin1", 0, 4) !== "dex\n") throw new Error("not a DEX file")
    const stringCount = buf.readUInt32LE(0x38)
    const stringOffset = buf.readUInt32LE(0x3c)
    const typeCount = buf.readUInt32LE(0x40)
    const typeOffset = buf.readUInt32LE(0x44)
    const strings = new Array(stringCount)
    for (let i = 0; i < stringCount; i++) {
        const dataOffset = buf.readUInt32LE(stringOffset + i * 4)
        const [, start] = uleb128(buf, dataOffset)
        const end = buf.indexOf(0, start)
        strings[i] = buf.toString("utf8", start, end < 0 ? buf.length : end)
    }
    const types = new Array(typeCount)
    for (let i = 0; i < typeCount; i++) types[i] = strings[buf.readUInt32LE(typeOffset + i * 4)]
    return { strings, types }
}

/** A minimal DEX holding the given strings (sorted, as DEX requires) and types, for tests. */
export function writeDex(strings, types = []) {
    const all = [...new Set([...strings, ...types])].sort()
    const header = Buffer.alloc(0x70)
    header.write("dex\n035\0", 0, "latin1")
    const ids = Buffer.alloc(all.length * 4)
    const typeIds = Buffer.alloc(types.length * 4)
    const data = []
    let offset = 0x70 + ids.length + typeIds.length
    all.forEach((s, i) => {
        const bytes = Buffer.from(s, "utf8")
        const len = []
        let n = s.length
        do {
            len.push((n & 0x7f) | (n > 0x7f ? 0x80 : 0))
            n >>>= 7
        } while (n)
        const item = Buffer.concat([Buffer.from(len), bytes, Buffer.from([0])])
        ids.writeUInt32LE(offset, i * 4)
        data.push(item)
        offset += item.length
    })
    types.forEach((t, i) => typeIds.writeUInt32LE(all.indexOf(t), i * 4))
    header.writeUInt32LE(all.length, 0x38)
    header.writeUInt32LE(0x70, 0x3c)
    header.writeUInt32LE(types.length, 0x40)
    header.writeUInt32LE(0x70 + ids.length, 0x44)
    return Buffer.concat([header, ids, typeIds, ...data])
}

/** Printable runs of a binary (a `strings`, for libapp.so and other native libraries). */
export function printableStrings(buf, min = 6) {
    const out = []
    let start = -1
    for (let i = 0; i <= buf.length; i++) {
        const b = buf[i]
        const printable = b >= 0x20 && b < 0x7f
        if (printable && start < 0) start = i
        else if (!printable && start >= 0) {
            if (i - start >= min) out.push(buf.toString("latin1", start, i))
            start = -1
        }
    }
    return out
}
