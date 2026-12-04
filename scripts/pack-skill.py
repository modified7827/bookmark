# 重新生成 public/skill.zip（扩展包内置的 AI 技能包）。
# 与 bridge/server.py 的 /skill.zip 端点同内容：skill/ 目录全部文件 + server.py 本体。
# 用法：pnpm skill:pack（bridge/ 下任何文件改动后跑一次，再提交）

import os
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKILL_DIR = os.path.join(ROOT, "bridge", "skill")
SERVER_PY = os.path.join(ROOT, "bridge", "server.py")
OUT = os.path.join(ROOT, "public", "skill.zip")

with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
    for name in sorted(os.listdir(SKILL_DIR)):
        p = os.path.join(SKILL_DIR, name)
        if os.path.isfile(p):
            z.write(p, arcname=name)
    z.write(SERVER_PY, arcname="server.py")

with zipfile.ZipFile(OUT) as z:
    print(f"public/skill.zip <- {z.namelist()}")
