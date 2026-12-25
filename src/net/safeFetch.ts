/**
 * Fetch an toàn cho URL lấy từ bên ngoài (HN, RSS, og:image).
 * Máy chạy worker là host Coolify, cùng mạng với nhiều dịch vụ nội bộ, nên phải chặn SSRF:
 *  - chỉ http/https, cổng 80/443
 *  - phân giải DNS trong chính lúc kết nối (lookup hook) và chặn mọi IP nội bộ -> không bị DNS rebinding
 *  - tự xử lý redirect (tối đa 3), kiểm tra lại từng bước
 *  - giới hạn dung lượng và thời gian
 */
import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import net from "node:net";

export const UA = "Mozilla/5.0 (X11; Linux x86_64) DevPulseBot/0.1 (+https://blog.hdung7903.id.vn)";

const blocked = new net.BlockList();
for (const [a, p] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(a, p, "ipv4");
for (const [a, p] of [
  ["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96], ["2001:db8::", 32],
] as const) blocked.addSubnet(a, p, "ipv6");

export function isPublicIp(ip: string): boolean {
  const v = net.isIP(ip);
  if (v === 4) return !blocked.check(ip, "ipv4");
  if (v === 6) {
    const mapped = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicIp(mapped[1]);
    if (/^::ffff:/i.test(ip)) return false; // dạng hex của IPv4-mapped
    return !blocked.check(ip, "ipv6");
  }
  return false;
}

export class BlockedUrlError extends Error {}

const safeLookup: net.LookupFunction = (hostname, options, cb) => {
  dns.lookup(hostname, { all: true }, (err, addrs) => {
    if (err) return cb(err, "", 0);
    const bad = addrs.find((a) => !isPublicIp(a.address));
    if (!addrs.length || bad) {
      return cb(new BlockedUrlError(`Chặn ${hostname} -> ${bad?.address ?? "không có IP"} (địa chỉ nội bộ)`), "", 0);
    }
    if ((options as dns.LookupOptions).all) return (cb as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, addrs);
    cb(null, addrs[0].address, addrs[0].family);
  });
};

function checkUrl(u: URL) {
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new BlockedUrlError(`Chặn scheme ${u.protocol}`);
  if (u.port && u.port !== "80" && u.port !== "443") throw new BlockedUrlError(`Chặn cổng ${u.port}`);
  if (u.username || u.password) throw new BlockedUrlError("Chặn URL có thông tin đăng nhập");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && !isPublicIp(host)) throw new BlockedUrlError(`Chặn IP ${host}`);
}

export type SafeResponse = { status: number; url: string; contentType: string; body: Buffer; truncated: boolean };

export async function safeFetch(
  input: string,
  opts: { maxBytes: number; timeoutMs?: number; accept?: string; truncate?: boolean; maxRedirects?: number },
): Promise<SafeResponse> {
  const { maxBytes, timeoutMs = 20_000, accept = "*/*", truncate = false, maxRedirects = 3 } = opts;
  const deadline = Date.now() + timeoutMs;
  let url = new URL(input);
  for (let hop = 0; ; hop++) {
    checkUrl(url);
    const res = await requestOnce(url, { accept, maxBytes, truncate, timeoutMs: Math.max(1000, deadline - Date.now()) });
    if (res.location && res.status >= 300 && res.status < 400) {
      if (hop >= maxRedirects) throw new Error(`Quá ${maxRedirects} lần redirect`);
      url = new URL(res.location, url);
      continue;
    }
    return { status: res.status, url: url.toString(), contentType: res.contentType, body: res.body, truncated: res.truncated };
  }
}

function requestOnce(
  url: URL,
  o: { accept: string; maxBytes: number; truncate: boolean; timeoutMs: number },
): Promise<{ status: number; location?: string; contentType: string; body: Buffer; truncated: boolean }> {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(
      url,
      {
        method: "GET",
        lookup: safeLookup,
        headers: { "user-agent": UA, accept: o.accept, "accept-encoding": "identity" },
        timeout: o.timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const contentType = String(res.headers["content-type"] ?? "");
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          return resolve({ status, location: res.headers.location, contentType, body: Buffer.alloc(0), truncated: false });
        }
        const declared = Number(res.headers["content-length"] ?? 0);
        if (!o.truncate && declared > o.maxBytes) {
          res.destroy();
          return reject(new Error(`Phản hồi quá lớn (${declared} byte)`));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        let done = false;
        res.on("data", (c: Buffer) => {
          if (done) return;
          size += c.length;
          if (size > o.maxBytes) {
            done = true;
            res.destroy();
            if (!o.truncate) return reject(new Error(`Phản hồi vượt ${o.maxBytes} byte`));
            chunks.push(c.subarray(0, c.length - (size - o.maxBytes)));
            return resolve({ status, contentType, body: Buffer.concat(chunks), truncated: true });
          }
          chunks.push(c);
        });
        res.on("end", () => {
          if (!done) resolve({ status, contentType, body: Buffer.concat(chunks), truncated: false });
        });
        res.on("error", (e) => !done && reject(e));
      },
    );
    req.on("timeout", () => req.destroy(new Error(`Quá thời gian ${o.timeoutMs}ms`)));
    req.on("error", reject);
    req.end();
  });
}
