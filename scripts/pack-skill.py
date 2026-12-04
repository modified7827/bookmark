# 同步 public/skill/ 散装技能文件（商店审核不允许包内嵌 zip，故不发 skill.zip 实体）。
# 来源：bridge/skill/* + bridge/server.py；前端下载时现场拼 zip（src/util/skillPack.ts）。
# 用法：pnpm skill:pack（bridge/ 下任何文件改动后跑一次，再提交）

import os
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKILL_DIR = os.path.join(ROOT, "bridge", "skill")
SERVER_PY = os.path.join(ROOT, "bridge", "server.py")
OUT_DIR = os.path.join(ROOT, "public", "skill")

os.makedirs(OUT_DIR, exist_ok=True)
copied = []
for name in sorted(os.listdir(SKILL_DIR)):
    src = os.path.join(SKILL_DIR, name)
    if os.path.isfile(src):
        shutil.copyfile(src, os.path.join(OUT_DIR, name))
        copied.append(name)
shutil.copyfile(SERVER_PY, os.path.join(OUT_DIR, "server.py"))
copied.append("server.py")
print(f"public/skill/ <- {copied}")
