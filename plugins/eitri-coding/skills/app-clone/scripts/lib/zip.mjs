// Reads APKs (ZIP archives) without external tools: the central directory, then stored or deflated entries.
// writeZip exists for test fixtures.
import { deflateRawSync, inflateRawSync } from "node:zlib"

const EOCD = 0x06054b50
const CENTRAL = 0x02014b50
const LOCAL = 0x04034b50

/** @returns {{ entries: {name, size, compressedSize, method, offset}[], read(name): Buffer|null, has(name): boolean }} */
export function openZip(buffer) {
    let eocd = -1
    for (let p = buffer.length - 22; p >= Math.max(0, buffer.length - 22 - 0xffff); p--) {
        if (buffer.readUInt32LE(p) === EOCD) {
            eocd = p
            break
        }
    }
    if (eocd < 0) throw new Error("not a zip archive (no end of central directory)")
    const count = buffer.readUInt16LE(eocd + 10)
    let p = buffer.readUInt32LE(eocd + 16)
    const entries = []
    for (let n = 0; n < count && p + 46 <= buffer.length; n++) {
        if (buffer.readUInt32LE(p) !== CENTRAL) break
        const method = buffer.readUInt16LE(p + 10)
        const compressedSize = buffer.readUInt32LE(p + 20)
        const size = buffer.readUInt32LE(p + 24)
        const nameLength = buffer.readUInt16LE(p + 28)
        const extraLength = buffer.readUInt16LE(p + 30)
        const commentLength = buffer.readUInt16LE(p + 32)
        const offset = buffer.readUInt32LE(p + 42)
        const name = buffer.toString("utf8", p + 46, p + 46 + nameLength)
        entries.push({ name, size, compressedSize, method, offset })
        p += 46 + nameLength + extraLength + commentLength
    }
    const byName = new Map(entries.map((e) => [e.name, e]))
    const read = (name) => {
        const entry = typeof name === "string" ? byName.get(name) : name
        if (!entry) return null
        const o = entry.offset
        if (buffer.readUInt32LE(o) !== LOCAL) throw new Error(`zip: bad local header for ${entry.name}`)
        const start = o + 30 + buffer.readUInt16LE(o + 26) + buffer.readUInt16LE(o + 28)
        const data = buffer.subarray(start, start + entry.compressedSize)
        if (entry.method === 0) return Buffer.from(data)
        if (entry.method === 8) return inflateRawSync(data)
        throw new Error(`zip: unsupported compression ${entry.method} for ${entry.name}`)
    }
    return { entries, read, has: (name) => byName.has(name) }
}

/** files: { name: Buffer|string } → zip Buffer (deflated). */
export function writeZip(files) {
    const locals = []
    const centrals = []
    let offset = 0
    for (const [name, content] of Object.entries(files)) {
        const data = Buffer.isBuffer(content) ? content : Buffer.from(content)
        const packed = deflateRawSync(data)
        const nameBuf = Buffer.from(name)
        const local = Buffer.alloc(30)
        local.writeUInt32LE(LOCAL, 0)
        local.writeUInt16LE(20, 4)
        local.writeUInt16LE(8, 8)
        local.writeUInt32LE(packed.length, 18)
        local.writeUInt32LE(data.length, 22)
        local.writeUInt16LE(nameBuf.length, 26)
        locals.push(local, nameBuf, packed)
        const central = Buffer.alloc(46)
        central.writeUInt32LE(CENTRAL, 0)
        central.writeUInt16LE(20, 4)
        central.writeUInt16LE(20, 6)
        central.writeUInt16LE(8, 10)
        central.writeUInt32LE(packed.length, 20)
        central.writeUInt32LE(data.length, 24)
        central.writeUInt16LE(nameBuf.length, 28)
        central.writeUInt32LE(offset, 42)
        centrals.push(central, nameBuf)
        offset += 30 + nameBuf.length + packed.length
    }
    const centralBuf = Buffer.concat(centrals)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(EOCD, 0)
    end.writeUInt16LE(Object.keys(files).length, 8)
    end.writeUInt16LE(Object.keys(files).length, 10)
    end.writeUInt32LE(centralBuf.length, 12)
    end.writeUInt32LE(offset, 16)
    return Buffer.concat([...locals, centralBuf, end])
}
