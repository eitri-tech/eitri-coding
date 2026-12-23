import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const script = fileURLToPath(new URL("../shared-changes.mjs", import.meta.url))
const shared = "eitri-shopping-example-shared"
const conf = "eitri-app.conf.js"
const config = (name, version, pin) => "module.exports = " + JSON.stringify({
    name, version, messageVersion: "Release " + version,
    ...(pin && { "eitri-app-dependencies": { [shared]: { isEitriAppShared: true, version: pin } } }),
})

function fixture(t) {
    const tmp = realpathSync(mkdtempSync(join(tmpdir(), "shared-changes-")))
    t.after(() => rmSync(tmp, { recursive: true, force: true }))
    const root = join(tmp, "workspace")
    mkdirSync(root)
    const env = {
        ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: join(tmp, "empty-git-config"),
        GIT_ALLOW_PROTOCOL: "file",
        CLAUDE_PLUGIN_DATA: join(tmp, "cache"),
    }
    writeFileSync(env.GIT_CONFIG_GLOBAL, "[user]\nname = Test\nemail = test@example.com\n")
    const git = (cwd, ...args) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim()
    const init = cwd => git(cwd, "init", "-q", "-b", "main", "--template=")
    const write = (file, content) => {
        const target = join(root, file)
        mkdirSync(dirname(target), { recursive: true })
        writeFileSync(target, content)
    }
    const commit = (cwd, message) => {
        git(cwd, "add", ".")
        git(cwd, "commit", "-qm", message)
        return git(cwd, "rev-parse", "HEAD")
    }
    const run = (...args) => JSON.parse(execFileSync(process.execPath, [script, "--root", root, ...args], {
        cwd: root, env, encoding: "utf8",
    }))
    const hook = (file, before, toolName = "Edit", session = "test-session") =>
        execFileSync(process.execPath, [script, "--hook"], {
            cwd: root, env: { ...env, PATH: tmp }, encoding: "utf8",
            input: JSON.stringify({
                cwd: root, session_id: session, hook_event_name: "PostToolUse", tool_name: toolName,
                tool_input: { file_path: join(root, file) }, tool_response: { originalFile: before },
            }),
        })
    return { root, git, init, write, commit, run, hook }
}

function history(t) {
    const f = fixture(t)
    f.init(f.root)
    f.write("app-config.yaml", "eitri-apps:\n  - path: app\n  - path: shared\n    shared: true\n")
    f.write("app/" + conf, config("app", "1.0.0", "1.0.0"))
    const release = version => {
        f.write("shared/" + conf, config(shared, version))
        return f.commit(f.root, "Release " + version)
    }
    const first = release("1.0.0")
    const tag = (version, sha) => f.git(f.root, "tag", "shared-" + version, sha)
    const report = (...args) => {
        const { libraries } = f.run("--only", shared, ...args)
        assert.equal(libraries.length, 1)
        assert.equal(libraries[0].kind, "sibling")
        return libraries[0]
    }
    return { ...f, first, release, tag, report }
}

test("resolves validated tags and fills untagged releases from conf history", t => {
    const { first, release, tag, report } = history(t)
    const second = release("1.1.0")
    const third = release("1.2.0")
    tag("1.0.0", first)
    tag("1.2.0", third)
    const { changelog } = report()
    assert.deepEqual(changelog.from, { sha: first, via: "tag", ambiguous: false, why: null })
    assert.deepEqual(changelog.to, { sha: third, via: "tag", ambiguous: false, why: null })
    assert.deepEqual(changelog.releases, [
        { version: "1.1.0", messageVersion: "Release 1.1.0", sha: second.slice(0, 7), via: "conf-history" },
        { version: "1.2.0", messageVersion: "Release 1.2.0", sha: third.slice(0, 7), via: "tag" },
    ])
})

test("resolves versions from conf history when a tag is missing or mismatched", t => {
    const { first, release, tag, report } = history(t)
    const second = release("1.1.0")
    tag("1.1.0", first)
    const { changelog } = report()
    assert.deepEqual(changelog.from, { sha: first, via: "conf-history", ambiguous: false, why: null })
    assert.deepEqual(changelog.to, { sha: second, via: "conf-history", ambiguous: false, why: null })
    assert.equal(changelog.releases[0].via, "conf-history")
})

test("marks a rollback and re-bump ambiguous and names both candidates", t => {
    const { release, report } = history(t)
    const firstBump = release("1.1.0")
    release("1.0.0")
    const secondBump = release("1.1.0")
    const { changelog } = report()
    assert.equal(changelog.to.via, "conf-history")
    assert.equal(changelog.to.sha, secondBump)
    assert.equal(changelog.to.ambiguous, true)
    assert.ok(changelog.notes.includes(changelog.to.why))
    assert.ok(changelog.to.why.includes(firstBump.slice(0, 7)))
    assert.ok(changelog.to.why.includes(secondBump.slice(0, 7)))
})

test("reports commit truncation in both ranges and omits the note when all commits fit", t => {
    const { release, report, write, commit, root } = history(t)
    for (const [version, value] of [["1.1.0", "first"], ["1.2.0", "second"]]) {
        write("shared/src/export.js", "export default " + JSON.stringify(value))
        commit(root, value)
        release(version)
    }
    for (const range of ["changelog", "skipped"]) {
        const cut = report("--to", "1.1.0", "--max-commits", "1")[range]
        assert.equal(cut.commits.length, 1)
        assert.match(cut.notes.join("\n"), /1 of 2 commits.*--max-commits/)
        const full = report("--to", "1.1.0", "--max-commits", "2")[range]
        assert.equal(full.commits.length, 2)
        assert.deepEqual(full.notes, [])
    }
})

for (const independentlyCloned of [false, true]) {
    test("--pins-changed compares against the base in " + (independentlyCloned ? "separate clones" : "a single repo"), t => {
        const { root, git, init, write, commit, run } = fixture(t)
        const apps = ["home", "cart"]
        write("app-config.yaml", "eitri-apps:\n  - path: home\n  - path: cart\n")
        const bases = {}
        if (!independentlyCloned) init(root)
        for (const [index, app] of apps.entries()) {
            const dir = join(root, app)
            write(app + "/" + conf, config(app, "1.0.0", "1." + index + ".0"))
            if (!independentlyCloned) continue
            init(dir)
            bases[dir] = commit(dir, "Base " + app).slice(0, 10)
            const origin = join(root, app + "-origin")
            git(root, "clone", "-q", "--bare", dir, origin)
            rmSync(dir, { recursive: true })
            git(root, "clone", "-q", origin, dir)
            git(dir, "switch", "-qc", "bump")
        }
        if (!independentlyCloned) {
            bases[root] = commit(root, "Base").slice(0, 10)
            git(root, "switch", "-qc", "bump")
        }
        write("home/" + conf, config("home", "1.0.0", "2.0.0"))
        commit(independentlyCloned ? join(root, "home") : root, "Bump home")
        write("cart/" + conf, config("cart", "1.0.0", "2.1.0"))
        assert.deepEqual(run("--pins-changed"), {
            root, bases, baseResolved: true,
            changes: [{ lib: shared, from: ["1.0.0", "1.1.0"], to: ["2.0.0", "2.1.0"], apps }],
        })
    })
}

function nudge(output, transition) {
    const { hookSpecificOutput } = JSON.parse(output)
    assert.equal(hookSpecificOutput.hookEventName, "PostToolUse")
    assert.ok(hookSpecificOutput.additionalContext.includes(shared + ": " + transition))
    assert.match(hookSpecificOutput.additionalContext, /Suggested skill: `eitri-coding:eitri-shared-bump`/)
    assert.doesNotMatch(hookSpecificOutput.additionalContext, /mandatory/i)
}

test("Edit nudges once per session and shared pin version", t => {
    const { write, hook } = fixture(t)
    const before = config("app", "1.0.0", "1.0.0")
    const after = config("app", "1.0.0", "1.1.0")
    write(conf, after)
    nudge(hook(conf, before), "1.0.0 → 1.1.0")
    write("another/" + conf, after)
    assert.equal(hook("another/" + conf, before), "")
    nudge(hook(conf, before, "Edit", "other-session"), "1.0.0 → 1.1.0")
    write(conf, config("app", "1.0.0", "1.2.0"))
    nudge(hook(conf, after), "1.1.0 → 1.2.0")
})

for (const before of [null, config("app", "1.0.0", "1.0.0")]) {
    test("Write nudges when it " + (before === null ? "creates a config with a pin" : "changes a pin"), t => {
        const { write, hook } = fixture(t)
        write(conf, config("app", "1.0.0", "1.1.0"))
        nudge(hook(conf, before, "Write"), (before === null ? "(new)" : "1.0.0") + " → 1.1.0")
    })
}

test("hook stays silent for app-version-only edits, unrelated files and missing originalFile", t => {
    const { write, hook } = fixture(t)
    write(conf, config("app", "2.0.0", "1.1.0"))
    write("other.js", config("app", "2.0.0", "1.1.0"))
    assert.equal(hook(conf, config("app", "1.0.0", "1.1.0")), "")
    assert.equal(hook("other.js", config("app", "1.0.0", "1.0.0")), "")
    assert.equal(hook(conf, undefined), "")
    nudge(hook(conf, config("app", "1.0.0", "1.0.0")), "1.0.0 → 1.1.0")
})

test("says so when the unreleased list is cut, and only then", t => {
    const { release, report, write, commit, root } = history(t)
    release("1.1.0")
    const add = n => {
        write("shared/src/export.js", "export default " + n)
        commit(root, "Unreleased " + n)
    }
    for (let n = 1; n <= 20; n++) add(n)
    const full = report().changelog
    assert.equal(full.unreleased.length, 20)
    assert.deepEqual(full.notes, [])
    add(21)
    const cut = report().changelog
    assert.equal(cut.unreleased.length, 20)
    assert.match(cut.notes.join("\n"), /20 of 21 unreleased commits/)
})

test("names the tagged versions left unchecked past the tag limit", t => {
    const { release, report, tag, git, root } = history(t)
    git(root, "switch", "-qc", "side")
    for (let n = 1; n <= 40; n++) tag("1.0." + n, release("1.0." + n))
    const last = release("1.0.41")
    git(root, "switch", "-q", "main")
    release("1.1.0")
    const tagged40 = report().changelog
    assert.equal(tagged40.releases.length, 41)
    assert.deepEqual(tagged40.notes, [])
    tag("1.0.41", last)
    const cut = report().changelog
    assert.equal(cut.releases.length, 41)
    assert.match(cut.notes.join("\n"), /40-tag limit.*1\.0\.41/)
})
