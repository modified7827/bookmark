// 版本递增脚本：三段语义化 大版本.小更新.热修复（自 3.0.0 起）
// 用法：pnpm version:bump          默认热修复位 +1（3.0.0 -> 3.0.1）
//       pnpm version:bump minor    小更新位 +1，热修复归零（3.0.1 -> 3.1.0）
//       pnpm version:bump major    大版本 +1，其余归零（3.1.2 -> 4.0.0）
// 每次发版/上传商店前执行一次，禁止每次构建都跑
import { readFileSync, writeFileSync } from 'node:fs';

const level = process.argv[2] || 'patch';
if (!['patch', 'minor', 'major'].includes(level)) {
  console.error(`未知档位 "${level}"，仅支持 patch / minor / major`);
  process.exit(1);
}

const files = ['manifest/manifest.json', 'manifest/manifest-firefox.json'];
const main = JSON.parse(readFileSync(files[0], 'utf-8'));
const parts = main.version.split('.').map(Number);
if (parts.length !== 3 || parts.some(Number.isNaN)) {
  console.error(`版本号 ${main.version} 不是三段式 x.x.x，拒绝自动递增，请人工确认`);
  process.exit(1);
}
const idx = { major: 0, minor: 1, patch: 2 }[level];
parts[idx] += 1;
for (let i = idx + 1; i < 3; i++) parts[i] = 0;
const next = parts.join('.');

for (const f of files) {
  const data = JSON.parse(readFileSync(f, 'utf-8'));
  data.version = next;
  writeFileSync(f, JSON.stringify(data, null, 2) + '
');
}
console.log(`${main.version} -> ${next}（${level}，两个 manifest 已同步）`);
console.log('接下来：编写 public/changelogs/' + next + '.md 与 .en.md，pnpm run build 重新打包');
