import { test } from "node:test";
import assert from "node:assert/strict";
import { isPublicIp, safeFetch, BlockedUrlError } from "../src/net/safeFetch.ts";

test("isPublicIp chặn dải nội bộ, cho IP công khai", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.23.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0",
    "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1"]) {
    assert.equal(isPublicIp(ip), false, ip);
  }
  for (const ip of ["1.1.1.1", "140.82.112.3", "2606:4700:4700::1111"]) assert.equal(isPublicIp(ip), true, ip);
});

test("safeFetch từ chối scheme, cổng, IP và hostname nội bộ", async () => {
  for (const url of [
    "file:///etc/passwd",
    "http://127.0.0.1/",
    "http://[::1]/",
    "http://172.23.0.1/",
    "http://example.com:8000/",
    "http://localhost/",
    "http://user:pw@example.com/",
  ]) {
    await assert.rejects(safeFetch(url, { maxBytes: 1000, timeoutMs: 3000 }), BlockedUrlError, url);
  }
});
