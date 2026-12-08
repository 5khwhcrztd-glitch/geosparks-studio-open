// 生成软著"程序鉴别材料"：源代码前 30 页 + 后 30 页，每页 50 行
// 用法：node scripts/生成软著源程序材料.js
// 输出：docs/软著申请/程序鉴别材料_源代码.txt

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "docs", "软著申请", "程序鉴别材料_源代码.txt");
const LINES_PER_PAGE = 50;
const PAGES_EACH_SIDE = 30;

// 参与登记的源码文件（按模块重要性排序）
const FILES = [
  "backend/server.js",
  "backend/db.js",
  "backend/lib/evidenceChain.js",
  "backend/lib/commission.js",
  "backend/config/pricing.js",
  "backend/routes/taskRoutes.js",
  "backend/routes/expertRoutes.js",
  "backend/routes/orderRoutes.js",
  "backend/routes/dossierRoutes.js",
  "backend/routes/contentRoutes.js",
  "src/i18n/strings.ts",
  "src/i18n/topicsEn.ts",
  "src/i18n/index.ts",
  "src/config/materialMap.ts",
  "src/pages/research-trail/index.tsx",
  "src/pages/index/index.tsx",
  "src/pages/expert-hall/index.tsx",
  "src/pages/procurement/index.tsx",
  "src/pages/marketplace/index.tsx",
  "src/pages/admin/index.tsx",
  "src/pages/flow-demo/index.tsx",
  "src/components/LangToggle/index.tsx",
];

let all = [];
for (const rel of FILES) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) { console.log("跳过（不存在）:", rel); continue; }
  const lines = fs.readFileSync(p, "utf8").split(/\r?\n/);
  all.push(`/* ================= 文件: ${rel} ================= */`);
  all = all.concat(lines);
}
const total = all.length;
console.log(`源代码总行数: ${total}`);

const totalPages = Math.ceil(total / LINES_PER_PAGE);
const head = all.slice(0, PAGES_EACH_SIDE * LINES_PER_PAGE);
const tail = all.slice(Math.max(0, total - PAGES_EACH_SIDE * LINES_PER_PAGE));

const out = [];
let page = 1;
const emit = (lines, label) => {
  for (let i = 0; i < lines.length; i += LINES_PER_PAGE) {
    out.push(`第 ${page} 页（${label}）    软件名称：研迹中学生科研课题过程管理系统V1.0`);
    out.push(...lines.slice(i, i + LINES_PER_PAGE));
    out.push("");
    page++;
  }
};
emit(head, "程序前段");
emit(tail, "程序后段");

out.push(`/* 程序鉴别材料完：源代码共 ${total} 行，前 ${PAGES_EACH_SIDE} 页 + 后 ${PAGES_EACH_SIDE} 页，每页 ${LINES_PER_PAGE} 行 */`);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, out.join("\n"), "utf8");
console.log(`已生成: ${OUT}（共 ${page - 1} 页）`);
