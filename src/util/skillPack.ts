// 技能包现场打包：商店审核不允许扩展包内嵌 zip，故 public/skill/ 下放散装文件，
// 用户点"下载技能包"时在浏览器内拼出 STORE（无压缩）格式的 skill.zip。
// 文件总量 ~30KB，无压缩完全够用且实现零依赖。

const SKILL_FILES = ["SKILL.md", "client.py", "client.mjs", "server.py"];

// CRC32 表（zip 要求）
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

const crc32 = (d: Uint8Array): number => {
  let c = 0xffffffff;
  for (let i = 0; i < d.length; i++) c = CRC_TABLE[(c ^ d[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const u16 = (n: number) => new Uint8Array([n & 0xff, (n >> 8) & 0xff]);
const u32 = (n: number) =>
  new Uint8Array([n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff]);

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

// 拼 STORE 格式 zip：本地头 + 数据 + 中央目录 + 结尾记录
const buildZip = (entries: ZipEntry[]): Uint8Array => {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const e of entries) {
    const name = enc.encode(e.name);
    const crc = crc32(e.data);
    const head = [
      u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0),
      u32(crc), u32(e.data.length), u32(e.data.length), u16(name.length), u16(0),
    ];
    const headBytes = concat(...head);
    chunks.push(headBytes, name, e.data);
    central.push(
      concat(
        u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0),
        u32(crc), u32(e.data.length), u32(e.data.length), u16(name.length),
        u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset),
      ),
      name,
    );
    offset += headBytes.length + name.length + e.data.length;
  }

  const centralBytes = concat(...central);
  const end = concat(
    u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length),
    u32(centralBytes.length), u32(offset), u16(0),
  );
  return concat(...chunks, centralBytes, end);
};

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

export const downloadSkillPack = async (): Promise<void> => {
  const entries: ZipEntry[] = [];
  for (const name of SKILL_FILES) {
    const res = await fetch(chrome.runtime.getURL(`skill/${name}`));
    entries.push({ name, data: new Uint8Array(await res.arrayBuffer()) });
  }
  const url = URL.createObjectURL(new Blob([buildZip(entries)], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "skill.zip";
  a.click();
  URL.revokeObjectURL(url);
};
