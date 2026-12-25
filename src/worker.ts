import cron from "node-cron";
import { config, enabled } from "./config.js";
import { db, getPost } from "./db.js";
import { log } from "./log.js";
import { runGenerate, handleAction, recoverInterrupted } from "./pipeline.js";
import { publishPost } from "./publishers/index.js";
import { startBot, notify } from "./bot/telegram.js";
import { collect } from "./sources/index.js";

type Job = { id: number; type: string; payload: string };
type Action = "approve" | "blog_only" | "reject";

// Chỉ chạy một việc nặng tại một thời điểm (máy yếu RAM, render video tốn CPU).
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    log.info(`▶ ${name}`);
    const t = Date.now();
    try {
      return await fn();
    } finally {
      log.info(`■ ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
    }
  });
  chain = run.catch(() => {});
  return run;
}

async function runJob(job: Job) {
  const p = JSON.parse(job.payload || "{}");
  switch (job.type) {
    case "generate":
      return runGenerate(p.limit ? { limit: Number(p.limit) } : undefined);
    case "collect":
      return collect();
    case "publish": {
      const post = getPost(Number(p.postId));
      if (!post) throw new Error(`post ${p.postId} không tồn tại`);
      await publishPost(post, { blogOnly: !!p.blogOnly });
      db.prepare("UPDATE posts SET status='published', error=NULL, published_at=COALESCE(published_at, datetime('now')) WHERE id=?").run(post.id);
      return;
    }
    case "action":
      return handleAction(Number(p.postId), p.action as Action);
    default:
      throw new Error(`job type lạ: ${job.type}`);
  }
}

// Job bị bỏ dở do restart -> xếp lại; post đang tạo dở thì không ai làm tiếp -> failed.
db.prepare("UPDATE jobs SET status='queued' WHERE status='running'").run();
const orphans = recoverInterrupted();
if (orphans) log.warn(`${orphans} post đang tạo dở bị đánh dấu failed sau khi khởi động lại`);

let polling = false;
async function pollJobs() {
  if (polling) return;
  polling = true;
  try {
    for (;;) {
      const job = db.prepare("SELECT id, type, payload FROM jobs WHERE status='queued' ORDER BY id LIMIT 1").get() as Job | undefined;
      if (!job) break;
      db.prepare("UPDATE jobs SET status='running' WHERE id=?").run(job.id);
      try {
        await serial(`job#${job.id} ${job.type}`, () => runJob(job));
        db.prepare("UPDATE jobs SET status='done', finished_at=datetime('now') WHERE id=?").run(job.id);
      } catch (e) {
        const msg = (e as Error).message;
        log.error(`job#${job.id} lỗi: ${msg}`);
        db.prepare("UPDATE jobs SET status='failed', error=?, finished_at=datetime('now') WHERE id=?").run(msg, job.id);
        notify(`⚠️ Job ${job.type} #${job.id} lỗi: ${msg}`).catch(() => {});
      }
    }
  } finally {
    polling = false;
  }
}
setInterval(pollJobs, 5000);
pollJobs();

if (config.CRON_GENERATE && config.CRON_GENERATE !== "off") {
  cron.schedule(config.CRON_GENERATE, () => {
    db.prepare("INSERT INTO jobs(type) VALUES('generate')").run();
    pollJobs();
  }, { timezone: config.TZ });
}

if (enabled.telegram) {
  startBot((postId, action) => serial(`action ${action} #${postId}`, () => handleAction(postId, action)));
}

log.info(
  `DevPulse worker sẵn sàng. cron="${config.CRON_GENERATE}" ` +
    Object.entries(enabled).map(([k, v]) => `${k}:${v ? "on" : "off"}`).join(" "),
);
