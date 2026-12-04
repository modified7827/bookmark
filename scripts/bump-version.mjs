// 版本递增脚本：2.0.5.x 第四段 +1，同步写入 edge/firefox 两个 manifest
// 用法：pnpm version:bump  （每次发版/上传商店前执行一次，禁止每次构建都跑）
import { readFileSync, writeFileSync } from 'node:fs';

const files = ['manifest/manifest.json', 'manifest/manifest-firefox.json'];
const main = JSON.parse(readFileSync(files[0], 'utf-8'));
const parts = main.version.split('.');
if (parts.length !== 4) {
  console.error(`版本号 ${main.version} 不是四段式 x.x.x.x，拒绝自动递增，请人工确认`);
  process.exit(1);
}
parts[3] = String(Number(parts[3]) + 1);
const next = parts.join('.');

for (const f of files) {
  const data = JSON.parse(readFileSync(f, 'utf-8'));
  data.version = next;
  writeFileSync(f, JSON.stringify(data, null, 2) + '\n');
}
console.log(`${main.version} -> ${next}（两个 manifest 已同步）`);
console.log('接下来：pnpm run build 重新打包，提交时把版本变更一并 commit');
