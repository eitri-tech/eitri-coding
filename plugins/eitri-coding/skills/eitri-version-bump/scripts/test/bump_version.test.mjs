import { test } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "bump_version.mjs")

const conf = (body) => `export default {\n    name: 'app',\n${body}    title: 'App',\n}\n`

function workspace(files) {
    const dir = mkdtempSync(join(tmpdir(), "bump-"))
    for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, path)), { recursive: true })
        writeFileSync(join(dir, path), content)
    }
    return dir
}

const run = (dir, ...args) => spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: "utf8" })
const read = (dir, path = "eitri-app.conf.js") => readFileSync(join(dir, path), "utf8")

for (const [level, expected] of [["patch", "1.2.4"], ["minor", "1.3.0"], ["major", "2.0.0"]]) {
    test(`${level} bump rewrites only the version`, () => {
        const dir = workspace({ "eitri-app.conf.js": conf("    version: '1.2.3',\n") })
        const out = run(dir, level)
        assert.equal(out.status, 0, out.stderr)
        assert.equal(read(dir), conf(`    version: '${expected}',\n`))
        assert.match(out.stdout, new RegExp(`1\\.2\\.3 → ${expected.replaceAll(".", "\\.")}`))
    })
}

test("--message inserts versionMessage under the version with its indent and quotes", () => {
    const dir = workspace({ "eitri-app.conf.js": conf('    version: "1.0.0",\n') })
    assert.equal(run(dir, "patch", "-m", "New checkout").status, 0)
    assert.equal(read(dir), conf('    version: "1.0.1",\n    versionMessage: "New checkout",\n'))
})

test("--message replaces an existing versionMessage", () => {
    const dir = workspace({ "eitri-app.conf.js": conf("    version: '1.0.0',\n    versionMessage: 'old',\n") })
    assert.equal(run(dir, "minor", "--message", "Fresh").status, 0)
    assert.equal(read(dir), conf("    version: '1.1.0',\n    versionMessage: 'Fresh',\n"))
})

test("a bump without --message keeps the existing versionMessage", () => {
    const dir = workspace({ "eitri-app.conf.js": conf("    version: '1.0.0',\n    versionMessage: 'kept',\n") })
    assert.equal(run(dir, "patch").status, 0)
    assert.equal(read(dir), conf("    version: '1.0.1',\n    versionMessage: 'kept',\n"))
})

test("a message with quotes, backslashes and $ stays a valid string literal", async () => {
    const dir = workspace({ "eitri-app.conf.js": conf("    version: '1.0.0',\n") })
    const message = "Fix user's cart \\ $& total"
    assert.equal(run(dir, "patch", "-m", message).status, 0)
    assert.equal(run(dir, "patch", "-m", message).status, 0)
    const loaded = await import(`data:text/javascript,${encodeURIComponent(read(dir))}`)
    assert.equal(loaded.default.version, "1.0.2")
    assert.equal(loaded.default.versionMessage, message)
})

test("with no path, bumps every eitri-app.conf.js up to two levels deep, skipping node_modules", () => {
    const v = conf("    version: '0.1.0',\n")
    const dir = workspace({
        "home/eitri-app.conf.js": v,
        "apps/cart/eitri-app.conf.js": v,
        "apps/cart/deep/eitri-app.conf.js": v,
        "node_modules/x/eitri-app.conf.js": v,
    })
    assert.equal(run(dir, "patch").status, 0)
    assert.match(read(dir, "home/eitri-app.conf.js"), /0\.1\.1/)
    assert.match(read(dir, "apps/cart/eitri-app.conf.js"), /0\.1\.1/)
    assert.match(read(dir, "apps/cart/deep/eitri-app.conf.js"), /0\.1\.0/)
    assert.match(read(dir, "node_modules/x/eitri-app.conf.js"), /0\.1\.0/)
})

test("a file with no version is skipped and the others still bump", () => {
    const dir = workspace({ "a/eitri-app.conf.js": "export default {}\n", "b/eitri-app.conf.js": conf("    version: '1.0.0',\n") })
    const out = run(dir, "patch")
    assert.equal(out.status, 0)
    assert.match(out.stdout, /Skipping .*a\/eitri-app\.conf\.js: No semver version found/)
    assert.match(read(dir, "b/eitri-app.conf.js"), /1\.0\.1/)
})

test("an unknown level fails without touching files", () => {
    const dir = workspace({ "eitri-app.conf.js": conf("    version: '1.0.0',\n") })
    const out = run(dir, "huge")
    assert.equal(out.status, 1)
    assert.match(out.stderr, /level must be patch, minor, or major/)
    assert.match(read(dir), /1\.0\.0/)
})

test("no eitri-app.conf.js found is an error", () => {
    const out = run(workspace({}), "patch")
    assert.equal(out.status, 1)
    assert.match(out.stderr, /no eitri-app\.conf\.js found/)
})

test("--help and no arguments print usage", () => {
    for (const args of [["--help"], []]) {
        const out = run(workspace({}), ...args)
        assert.equal(out.status, 0)
        assert.match(out.stdout, /Usage:/)
    }
})

test("only the version key bumps, not a key that ends in version", () => {
    const dir = workspace({ "eitri-app.conf.js": "export default { conversion: '1.2.3', version: '2.0.0' }\n" })
    assert.equal(run(dir, "patch").status, 0)
    assert.equal(read(dir), "export default { conversion: '1.2.3', version: '2.0.1' }\n")
})

test("a path that does not exist is an error", () => {
    const out = run(workspace({}), "patch", "missing/eitri-app.conf.js", "-m", "Fix")
    assert.equal(out.status, 1)
    assert.match(out.stderr, /ENOENT/)
})

const realConf = (keyQuote, messageKey) => [
    "module.exports = {",
    `\t${keyQuote}name${keyQuote}: 'eitri-shopping-x-pdp',`,
    `\t${keyQuote}version${keyQuote}: '1.0.12',`,
    ...(messageKey ? [`\t${keyQuote}${messageKey}${keyQuote}: 'old',`] : []),
    `\t${keyQuote || "'"}eitri-app-dependencies${keyQuote || "'"}: {`,
    "\t\t'eitri-shopping-x-shared': { isEitriAppShared: true, version: '1.0.6' },",
    "\t\t'i18n': { options: { fallbackLng: 'pt-BR' }, version: '14.1.2' }",
    "\t},",
    "}",
    "",
].join("\n")
const loadCjs = (src) => {
    const module = { exports: {} }
    new Function("module", src)(module)
    return module.exports
}

for (const keyQuote of ["'", '"', ""]) {
    test(`module.exports with ${keyQuote || "bare"} keys: bumps the app, not a dependency's version`, () => {
        const dir = workspace({ "eitri-app.conf.js": realConf(keyQuote) })
        assert.equal(run(dir, "patch", "eitri-app.conf.js", "-m", "New PDP").status, 0)
        const conf = loadCjs(read(dir))
        assert.equal(conf.version, "1.0.13")
        assert.equal(conf.versionMessage, "New PDP")
        assert.equal(conf["eitri-app-dependencies"]["eitri-shopping-x-shared"].version, "1.0.6")
        assert.equal(conf["eitri-app-dependencies"].i18n.version, "14.1.2")
        assert.equal(Object.keys(conf["eitri-app-dependencies"]).length, 2)
        assert.match(read(dir), new RegExp(`\\t${keyQuote}versionMessage${keyQuote}: 'New PDP',\\n`))
    })
}

test("an existing messageVersion is the one updated, as shared libraries read it first", () => {
    const dir = workspace({ "eitri-app.conf.js": realConf("'", "messageVersion") })
    assert.equal(run(dir, "minor", "eitri-app.conf.js", "-m", "New").status, 0)
    const conf = loadCjs(read(dir))
    assert.equal(conf.version, "1.1.0")
    assert.equal(conf.messageVersion, "New")
    assert.equal(conf.versionMessage, undefined)
})

test("a multi-line message becomes one line, since CI reads the message with grep", () => {
    const dir = workspace({ "eitri-app.conf.js": realConf("'", "versionMessage") })
    assert.equal(run(dir, "patch", "eitri-app.conf.js", "-m", "First line\n\n  second line").status, 0)
    assert.equal(loadCjs(read(dir)).versionMessage, "First line second line")
})

test("a named file that cannot be bumped is an error", () => {
    const dir = workspace({ "eitri-app.conf.js": "module.exports = { name: 'x' }\n" })
    const out = run(dir, "patch", "eitri-app.conf.js")
    assert.equal(out.status, 1)
    assert.match(out.stderr, /No semver version found/)
})

test("a message with quotes is written but warns, since CI shells it into push-version -m '...'", () => {
    const dir = workspace({ "eitri-app.conf.js": conf("    version: '1.0.0',\n") })
    const out = run(dir, "patch", "-m", "Fix user's cart")
    assert.equal(out.status, 0)
    assert.match(out.stderr, /quotes in the message can break CI/)
    assert.doesNotMatch(run(dir, "patch", "-m", "Fix cart").stderr, /Warning/)
})
