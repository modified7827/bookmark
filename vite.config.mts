import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { viteStaticCopy } from 'vite-plugin-static-copy';
import zipPack from 'vite-plugin-zip-pack';
import fs from 'node:fs';
import path from 'node:path';

// 打包前裁剪 changelogs：zip 只保留当前版本的更新记录（仓库保留全量档案，包内只发当前版）
const pruneOldChangelogs = () => ({
  name: 'prune-old-changelogs',
  closeBundle() {
    const dir = './dist/changelogs';
    if (!fs.existsSync(dir)) return;
    const version = JSON.parse(fs.readFileSync('./dist/manifest.json', 'utf-8')).version;
    const keep = new Set([`${version}.md`, `${version}.en.md`]);
    for (const f of fs.readdirSync(dir)) {
      if (!keep.has(f)) fs.unlinkSync(path.join(dir, f));
    }
  }
});
// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  let target = process.env.target
  const manifestFileName = ["manifest", target ? `-${target}` : "", ".json"].filter(Boolean).join("");
  return {
    plugins: [
      vue(),
      viteStaticCopy({
        targets: [
          {
            src: `manifest/${manifestFileName}`,
            dest: './',
            rename: "manifest.json"
          }
        ]
      }),
      pruneOldChangelogs(),
      ...(process.env.NO_ZIP ? [] : [zipPack({
        inDir: './dist/',
        outDir: './dist',
        outFileName: `dist.zip`,
      })])
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url))
      }
    },
    base: "",
    define: {
      __INTLIFY_JIT_COMPILATION__: true
    }
  }
})
