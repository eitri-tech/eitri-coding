// PNG in and out without dependencies: what `adb exec-out screencap -p` writes (8-bit RGBA or RGB) and what the
// capture writes back (8-bit RGBA). Images are { width, height, data: Uint8Array RGBA }.
import { deflateSync, inflateSync } from "node:zlib"

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const CRC_TABLE = (() => {
    const table = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
        let c = n
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
        table[n] = c >>> 0
    }
    return table
})()
function crc32(buf) {
    let c = 0xffffffff
    for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
}

export function createImage(width, height, fill = [255, 255, 255, 255]) {
    const data = new Uint8Array(width * height * 4)
    for (let p = 0; p < data.length; p += 4) data.set(fill, p)
    return { width, height, data }
}

export function decodePng(buffer) {
    if (!buffer.subarray(0, 8).equals(SIGNATURE)) throw new Error("not a PNG")
    let p = 8
    let width = 0
    let height = 0
    let depth = 0
    let colorType = 0
    let interlace = 0
    let palette = null
    let transparency = null
    const idat = []
    while (p < buffer.length) {
        const length = buffer.readUInt32BE(p)
        const type = buffer.toString("ascii", p + 4, p + 8)
        const chunk = buffer.subarray(p + 8, p + 8 + length)
        if (type === "IHDR") {
            width = chunk.readUInt32BE(0)
            height = chunk.readUInt32BE(4)
            depth = chunk[8]
            colorType = chunk[9]
            interlace = chunk[12]
        } else if (type === "PLTE") palette = chunk
        else if (type === "tRNS") transparency = chunk
        else if (type === "IDAT") idat.push(chunk)
        else if (type === "IEND") break
        p += 12 + length
    }
    if (depth !== 8 || interlace) throw new Error(`PNG: only 8-bit non-interlaced images are supported (depth ${depth}, interlace ${interlace})`)
    const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType]
    if (!channels) throw new Error(`PNG: color type ${colorType} not supported`)
    const raw = inflateSync(Buffer.concat(idat))
    const stride = width * channels
    const pixels = new Uint8Array(stride * height)
    let prev = new Uint8Array(stride)
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)]
        const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
        const out = pixels.subarray(y * stride, (y + 1) * stride)
        for (let x = 0; x < stride; x++) {
            const a = x >= channels ? out[x - channels] : 0
            const b = prev[x]
            const c = x >= channels ? prev[x - channels] : 0
            let v = line[x]
            if (filter === 1) v += a
            else if (filter === 2) v += b
            else if (filter === 3) v += (a + b) >> 1
            else if (filter === 4) {
                const pa = Math.abs(b - c)
                const pb = Math.abs(a - c)
                const pc = Math.abs(a + b - 2 * c)
                v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
            }
            out[x] = v & 0xff
        }
        prev = out
    }
    const data = new Uint8Array(width * height * 4)
    for (let i = 0, o = 0; i < width * height; i++, o += 4) {
        const s = i * channels
        if (colorType === 6) data.set(pixels.subarray(s, s + 4), o)
        else if (colorType === 2) data.set([pixels[s], pixels[s + 1], pixels[s + 2], 255], o)
        else if (colorType === 0) data.set([pixels[s], pixels[s], pixels[s], 255], o)
        else if (colorType === 4) data.set([pixels[s], pixels[s], pixels[s], pixels[s + 1]], o)
        else {
            const k = pixels[s]
            data.set([palette[k * 3], palette[k * 3 + 1], palette[k * 3 + 2], transparency && k < transparency.length ? transparency[k] : 255], o)
        }
    }
    return { width, height, data }
}

export function encodePng({ width, height, data }) {
    const stride = width * 4
    const raw = Buffer.alloc((stride + 1) * height)
    for (let y = 0; y < height; y++) Buffer.from(data.buffer, data.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1)
    const chunk = (type, body) => {
        const head = Buffer.alloc(8)
        head.writeUInt32BE(body.length, 0)
        head.write(type, 4, "ascii")
        const crc = Buffer.alloc(4)
        crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0)
        return Buffer.concat([head, body, crc])
    }
    const ihdr = Buffer.alloc(13)
    ihdr.writeUInt32BE(width, 0)
    ihdr.writeUInt32BE(height, 4)
    ihdr[8] = 8
    ihdr[9] = 6
    return Buffer.concat([SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))])
}

export function crop(image, x, y, w, h) {
    x = Math.max(0, Math.round(x))
    y = Math.max(0, Math.round(y))
    w = Math.max(0, Math.min(Math.round(w), image.width - x))
    h = Math.max(0, Math.min(Math.round(h), image.height - y))
    const out = new Uint8Array(w * h * 4)
    for (let row = 0; row < h; row++) out.set(image.data.subarray(((y + row) * image.width + x) * 4, ((y + row) * image.width + x + w) * 4), row * w * 4)
    return { width: w, height: h, data: out }
}

/** Box-filter resize (downscale) / nearest (upscale). */
export function resize(image, width, height) {
    const out = new Uint8Array(width * height * 4)
    const sx = image.width / width
    const sy = image.height / height
    for (let y = 0; y < height; y++) {
        const y0 = Math.floor(y * sy)
        const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy))
        for (let x = 0; x < width; x++) {
            const x0 = Math.floor(x * sx)
            const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx))
            const acc = [0, 0, 0, 0]
            let n = 0
            for (let yy = y0; yy < Math.min(y1, image.height); yy++)
                for (let xx = x0; xx < Math.min(x1, image.width); xx++) {
                    const p = (yy * image.width + xx) * 4
                    for (let c = 0; c < 4; c++) acc[c] += image.data[p + c]
                    n++
                }
            for (let c = 0; c < 4; c++) out[(y * width + x) * 4 + c] = Math.round(acc[c] / Math.max(1, n))
        }
    }
    return { width, height, data: out }
}

/** Stacks images vertically (same width). */
export function stack(images) {
    const width = images[0]?.width ?? 0
    const height = images.reduce((sum, im) => sum + im.height, 0)
    const data = new Uint8Array(width * height * 4)
    let y = 0
    for (const im of images) {
        if (im.width !== width) throw new Error("stack: widths differ")
        data.set(im.data, y * width * 4)
        y += im.height
    }
    return { width, height, data }
}

export const pixel = (image, x, y) => {
    const p = (Math.min(image.height - 1, Math.max(0, y)) * image.width + Math.min(image.width - 1, Math.max(0, x))) * 4
    return [image.data[p], image.data[p + 1], image.data[p + 2], image.data[p + 3]]
}
