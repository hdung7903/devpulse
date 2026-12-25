/**
 * Chạy tay từng bước để test:
 *   npm run cli -- collect
 *   npm run cli -- generate [limit]
 *   npm run cli -- approve <postId> | blog <postId> | reject <postId>
 *   npm run cli -- publish <postId>
 *   npm run cli -- list
 */
import { db, getPost } from "./db.js";
import { collect } from "./sources/index.js";
import { runGenerate, handleAction } from "./pipeline.js";
import { publishPost } from "./publishers/index.js";

const [cmd, arg] = process.argv.slice(2);
const id = Number(arg);

switch (cmd) {
  case "collect":
    console.log(await collect(), "item mới");
    break;
  case "generate":
    console.log("Post đã tạo:", await runGenerate(arg ? { limit: id } : undefined));
    break;
  case "approve":
    await handleAction(id, "approve");
    break;
  case "blog":
    await handleAction(id, "blog_only");
    break;
  case "reject":
    await handleAction(id, "reject");
    break;
  case "publish": {
    const p = getPost(id);
    if (!p) throw new Error("không có post");
    await publishPost(p);
    break;
  }
  case "list":
    console.table(db.prepare("SELECT id, status, kind, slug, error FROM posts ORDER BY id DESC LIMIT 20").all());
    break;
  default:
    console.log("Lệnh: collect | generate [n] | approve|blog|reject|publish <id> | list");
}
process.exit(0);
