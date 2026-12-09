"""从运行时契约导出 OpenAPI；--check 用于检查文档是否同步。"""
import json
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "engine"))
from agent_contract import openapi

path = root / "docs/agent-api.openapi.json"
text = json.dumps(openapi(), ensure_ascii=False, indent=2) + "\n"
if "--check" in sys.argv:
    if path.read_text(encoding="utf-8") != text:
        raise SystemExit("OpenAPI 文档未同步，请运行 scripts/export-agent-api-schema.py")
else:
    path.write_text(text, encoding="utf-8")
print("OpenAPI contract is synchronized.")
