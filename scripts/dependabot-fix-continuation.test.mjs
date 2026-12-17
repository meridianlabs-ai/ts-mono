import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { selectContinuation } from "./dependabot-fix-continuation.mjs";

const pr = (number, overrides = {}) => ({
  number,
  url: `https://example.test/pull/${number}`,
  headRefName: "dependabot-fix/a",
  isCrossRepository: false,
  ...overrides,
});

test("selects the same-repo PR", () => {
  const r = selectContinuation([{ branch: "dependabot-fix/a", prs: [pr(7)] }]);
  assert.deepEqual(r.selected, {
    branch: "dependabot-fix/a",
    number: 7,
    url: pr(7).url,
  });
  assert.deepEqual(r.skipped, []);
});

test("never selects a fork PR, even on a matching branch name", () => {
  const r = selectContinuation([
    { branch: "dependabot-fix/a", prs: [pr(7, { isCrossRepository: true })] },
  ]);
  assert.equal(r.selected, null);
  assert.equal(r.skipped.length, 1);
  assert.match(r.skipped[0].reason, /fork/);
});

test("treats a missing isCrossRepository field as untrusted", () => {
  const r = selectContinuation([
    {
      branch: "dependabot-fix/a",
      prs: [pr(7, { isCrossRepository: undefined })],
    },
  ]);
  assert.equal(r.selected, null);
});

test("does not care who authored a same-repo PR", () => {
  const r = selectContinuation([
    { branch: "dependabot-fix/a", prs: [pr(7, { author: { login: "x" } })] },
  ]);
  assert.equal(r.selected.number, 7);
});

test("skips a branch with no open PR", () => {
  const r = selectContinuation([{ branch: "dependabot-fix/stale", prs: [] }]);
  assert.equal(r.selected, null);
  assert.deepEqual(r.skipped, [
    { branch: "dependabot-fix/stale", reason: "no open PR" },
  ]);
});

test("a fork PR on the same branch name does not shadow the same-repo PR", () => {
  const r = selectContinuation([
    {
      branch: "dependabot-fix/a",
      prs: [pr(9, { isCrossRepository: true }), pr(8)],
    },
  ]);
  assert.equal(r.selected.number, 8);
  assert.equal(r.skipped[0].number, 9);
});

test("with several eligible PRs, picks the oldest and reports the rest as skipped", () => {
  const r = selectContinuation([
    { branch: "dependabot-fix/b", prs: [pr(12)] },
    { branch: "dependabot-fix/a", prs: [pr(5)] },
  ]);
  assert.equal(r.selected.number, 5);
  assert.deepEqual(r.skipped, [
    {
      branch: "dependabot-fix/b",
      number: 12,
      reason: "also eligible; older PR 5 selected instead",
    },
  ]);
});

// End-to-end: real git against a local bare origin, `gh` replaced by a shim
// that serves canned JSON. Exercises the ls-remote parsing, the
// checkout/merge, and the report on stdout.
const SCRIPT = fileURLToPath(
  new URL("./dependabot-fix-continuation.mjs", import.meta.url)
);

// Keep the developer's global/system git config (gpgsign, hooksPath, ...)
// out of both the fixture commits and the script's own git calls.
const GIT_ENV = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };

const git = (cwd, ...args) => {
  const r = spawnSync(
    "git",
    [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.test",
      "-c",
      "init.defaultBranch=main",
      ...args,
    ],
    { cwd, encoding: "utf8", env: { ...process.env, ...GIT_ENV } }
  );
  assert.equal(r.status, 0, `git ${args.join(" ")}\n${r.stderr}`);
  return r.stdout.trim();
};

const FAKE_GH = `#!/usr/bin/env node
const { readFileSync } = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "pr" && args[1] === "list") {
  const head = args[args.indexOf("--head") + 1];
  const prs = JSON.parse(readFileSync(process.env.FAKE_GH_PRS, "utf8"));
  console.log(JSON.stringify(prs.filter((p) => p.headRefName === head)));
} else {
  console.error("fake gh: unexpected", args);
  process.exit(2);
}
`;

const BATCH_BRANCH = {
  name: "dependabot-fix/batch",
  file: "pnpm-workspace.yaml",
  content: "overrides:\n  a: ^2\n",
};
const BATCH_PR = pr(4, { headRefName: BATCH_BRANCH.name });

// Origin gets main plus `branches` ({ name, file, content }), then
// mainChange on top of main; the clone starts on main.
const fixture = (branches, mainChange) => {
  const root = mkdtempSync(join(tmpdir(), "dbf-"));
  const seed = join(root, "seed");
  git(root, "init", "-q", seed);
  writeFileSync(join(seed, "pnpm-workspace.yaml"), "overrides:\n  a: ^1\n");
  writeFileSync(join(seed, "other.txt"), "base\n");
  git(seed, "add", ".");
  git(seed, "commit", "-qm", "base");
  for (const b of branches) {
    git(seed, "checkout", "-qb", b.name);
    writeFileSync(join(seed, b.file), b.content);
    git(seed, "commit", "-qam", `branch ${b.name}`);
    git(seed, "checkout", "-q", "main");
  }
  if (mainChange) {
    writeFileSync(join(seed, mainChange.file), mainChange.content);
    git(seed, "commit", "-qam", "main moves on");
  }
  const origin = join(root, "origin.git");
  git(root, "clone", "-q", "--bare", seed, origin);
  const work = join(root, "work");
  git(root, "clone", "-q", origin, work);

  const bin = join(root, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), FAKE_GH, { mode: 0o755 });
  return { root, work, bin };
};

const runScript = ({ root, work, bin }, prs, args = []) => {
  const prsFile = join(root, "prs.json");
  writeFileSync(prsFile, JSON.stringify(prs));
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: work,
    encoding: "utf8",
    env: {
      ...process.env,
      ...GIT_ENV,
      PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}`,
      FAKE_GH_PRS: prsFile,
      DEFAULT_BRANCH: "main",
    },
  });
};

test("e2e: fork PR named dependabot-fix/* is skipped and nothing is checked out", (t) => {
  const fx = fixture([
    { name: "dependabot-fix/evil", file: "other.txt", content: "evil\n" },
  ]);
  t.after(() => rmSync(fx.root, { recursive: true, force: true }));
  const r = runScript(fx, [
    pr(3, { headRefName: "dependabot-fix/evil", isCrossRepository: true }),
  ]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(
    r.stdout,
    /skipped `dependabot-fix\/evil` \(PR 3\): cross-repository/
  );
  assert.match(r.stdout, /none: no eligible continuation PR/);
  assert.equal(git(fx.work, "rev-parse", "--abbrev-ref", "HEAD"), "main");
  assert.equal(readFileSync(join(fx.work, "other.txt"), "utf8"), "base\n");
});

test("e2e: no dependabot-fix branches in origin prints none and leaves the checkout alone", (t) => {
  const fx = fixture([]);
  t.after(() => rmSync(fx.root, { recursive: true, force: true }));
  const r = runScript(fx, []);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /none: no `dependabot-fix\/\*` branch in origin/);
  assert.equal(git(fx.work, "rev-parse", "--abbrev-ref", "HEAD"), "main");
});

test("e2e: same-repo PR is checked out with main merged cleanly", (t) => {
  const fx = fixture([BATCH_BRANCH], { file: "other.txt", content: "main\n" });
  t.after(() => rmSync(fx.root, { recursive: true, force: true }));
  const tip = git(fx.work, "rev-parse", `origin/${BATCH_BRANCH.name}`);
  const r = runScript(fx, [BATCH_PR]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(
    r.stdout.includes(
      `continuing \`${BATCH_BRANCH.name}\` (PR 4, ${BATCH_PR.url})`
    ),
    r.stdout
  );
  assert.match(r.stdout, /merged `main`: clean/);
  assert.notEqual(git(fx.work, "rev-parse", "HEAD"), tip);
  assert.equal(
    git(fx.work, "rev-parse", "--abbrev-ref", "HEAD"),
    BATCH_BRANCH.name
  );
  assert.equal(
    git(fx.work, "rev-parse", "--abbrev-ref", "@{upstream}"),
    `origin/${BATCH_BRANCH.name}`
  );
  assert.equal(readFileSync(join(fx.work, "other.txt"), "utf8"), "main\n");
  assert.equal(
    readFileSync(join(fx.work, "pnpm-workspace.yaml"), "utf8"),
    BATCH_BRANCH.content
  );
  assert.equal(git(fx.work, "status", "--porcelain"), "");
});

test("e2e: merge conflicts are reported and left in the worktree", (t) => {
  const fx = fixture([BATCH_BRANCH], {
    file: "pnpm-workspace.yaml",
    content: "overrides:\n  a: ^3\n",
  });
  t.after(() => rmSync(fx.root, { recursive: true, force: true }));
  const r = runScript(fx, [BATCH_PR]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /merged `main`: CONFLICTS left in the worktree/);
  assert.equal(
    git(fx.work, "rev-parse", "--abbrev-ref", "HEAD"),
    BATCH_BRANCH.name
  );
  assert.match(
    readFileSync(join(fx.work, "pnpm-workspace.yaml"), "utf8"),
    /^<{7} /m
  );
});

test("e2e: a failed read of origin's branches fails the script and checks nothing out", (t) => {
  const fx = fixture([BATCH_BRANCH]);
  t.after(() => rmSync(fx.root, { recursive: true, force: true }));
  git(fx.work, "remote", "set-url", "origin", join(fx.root, "missing.git"));
  const r = runScript(fx, [BATCH_PR]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /git ls-remote/);
  assert.equal(git(fx.work, "rev-parse", "--abbrev-ref", "HEAD"), "main");
});

test("e2e: a gh failure fails the script rather than reporting nothing to continue", (t) => {
  const fx = fixture([BATCH_BRANCH]);
  t.after(() => rmSync(fx.root, { recursive: true, force: true }));
  writeFileSync(join(fx.bin, "gh"), "#!/bin/sh\nexit 4\n", { mode: 0o755 });
  const r = runScript(fx, []);
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.stdout, /none:/);
  assert.equal(git(fx.work, "rev-parse", "--abbrev-ref", "HEAD"), "main");
});

test("e2e: an argument such as the removed --select-only is refused before any checkout", (t) => {
  const fx = fixture([BATCH_BRANCH]);
  t.after(() => rmSync(fx.root, { recursive: true, force: true }));
  const r = runScript(fx, [BATCH_PR], ["--select-only"]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /takes no arguments/);
  assert.equal(git(fx.work, "rev-parse", "--abbrev-ref", "HEAD"), "main");
});

test("e2e: a batch branch checked out in another worktree is refused and left alone", (t) => {
  const fx = fixture([BATCH_BRANCH], { file: "other.txt", content: "main\n" });
  t.after(() => rmSync(fx.root, { recursive: true, force: true }));
  const other = join(fx.root, "other");
  git(fx.work, "worktree", "add", "-q", other, BATCH_BRANCH.name);
  const tip = git(other, "rev-parse", "HEAD");
  const r = runScript(fx, [BATCH_PR]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /git branch -f/);
  assert.equal(git(other, "rev-parse", "HEAD"), tip);
  assert.equal(git(other, "status", "--porcelain"), "");
  assert.equal(git(fx.work, "rev-parse", "--abbrev-ref", "HEAD"), "main");
});

test("e2e: a batch branch mid-rebase in another worktree is refused", (t) => {
  const fx = fixture([BATCH_BRANCH], { file: "other.txt", content: "main\n" });
  t.after(() => rmSync(fx.root, { recursive: true, force: true }));
  const other = join(fx.root, "other");
  git(fx.work, "worktree", "add", "-q", other, BATCH_BRANCH.name);
  const tip = git(other, "rev-parse", "HEAD");
  const rebase = spawnSync(
    "git",
    [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.test",
      "rebase",
      "--exec",
      "false",
      "origin/main",
    ],
    { cwd: other, encoding: "utf8", env: { ...process.env, ...GIT_ENV } }
  );
  assert.equal(rebase.status, 1, rebase.stderr);
  assert.equal(git(other, "rev-parse", "--abbrev-ref", "HEAD"), "HEAD");
  const r = runScript(fx, [BATCH_PR]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /git branch -f/);
  assert.equal(git(fx.work, "rev-parse", BATCH_BRANCH.name), tip);
});

test("e2e: a rerun from the worktree already on the batch branch continues", (t) => {
  const fx = fixture([BATCH_BRANCH], { file: "other.txt", content: "main\n" });
  t.after(() => rmSync(fx.root, { recursive: true, force: true }));
  git(fx.work, "checkout", "-q", BATCH_BRANCH.name);
  const r = runScript(fx, [BATCH_PR]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /merged `main`: clean/);
  assert.equal(
    git(fx.work, "rev-parse", "--abbrev-ref", "HEAD"),
    BATCH_BRANCH.name
  );
});
