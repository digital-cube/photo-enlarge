import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../../scripts/mac-check.sh", import.meta.url));

const run = (env: NodeJS.ProcessEnv) =>
  spawnSync(SCRIPT, { env: { ...process.env, ...env }, encoding: "utf8" });

test("mac-check: nedostupan Mac daje izlaz 1 i komandu za tunel", () => {
  // Port 1 na ovoj mašini niko ne sluša.
  const { status, stdout } = run({ MAC_SSH_HOST: "127.0.0.1", MAC_SSH_PORT: "1" });
  assert.equal(status, 1);
  assert.match(stdout, /Mac nije dostupan/);
  assert.match(stdout, /caffeinate -ims ssh -N .* -R 127\.0\.0\.1:1:127\.0\.0\.1:22 igor-test-max/);
});

test("mac-check: dostupan Mac daje izlaz 0, a na njemu se izvršava samo `true`", async () => {
  // Lažni `ssh` ispred pravog u PATH-u: test ne zavisi od toga da li je Mac uključen.
  const dir = await mkdtemp(join(tmpdir(), "mac-check-"));
  try {
    await writeFile(join(dir, "ssh"), `#!/bin/sh\necho "$@" > "${dir}/args"\n`);
    await chmod(join(dir, "ssh"), 0o755);
    const { status, stdout } = run({
      PATH: `${dir}:${process.env.PATH}`,
      MAC_SSH_HOST: "mac.test",
      MAC_SSH_PORT: "2222",
      MAC_SSH_USER: "ana",
    });
    assert.equal(status, 0);
    assert.equal(stdout, "Mac je dostupan\n");
    assert.equal(
      await readFile(join(dir, "args"), "utf8"),
      "-p 2222 -o BatchMode=yes -o ConnectTimeout=5 ana@mac.test true\n",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
