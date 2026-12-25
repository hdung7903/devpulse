import { test } from "node:test";
import assert from "node:assert/strict";
import { testEnv } from "./helpers.ts";

testEnv();
const { run, TimeoutError } = await import("../src/media/tts.ts");

test("run(): hết giờ thì reject ngay kể cả khi tiến trình cháu còn giữ pipe", async () => {
  const t = Date.now();
  // bash bị SIGKILL nhưng `sleep` (con của bash) vẫn giữ stdout -> trước đây 'close' không bao giờ tới.
  await assert.rejects(run("bash", ["-c", "sleep 30; true"], { timeoutMs: 500 }), (e) => e instanceof TimeoutError && /quá thời gian/.test(e.message));
  assert.ok(Date.now() - t < 5000, `mất ${Date.now() - t}ms`);
});

test("run(): lỗi thường vẫn báo mã thoát + stderr", async () => {
  await assert.rejects(run("bash", ["-c", "echo boom >&2; exit 3"]), /mã 3: boom/);
  assert.equal(await run("bash", ["-c", "echo ok"]), "ok\n");
});
