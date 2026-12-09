"""智能体 API 的命令契约，同时生成运行时校验和 OpenAPI 文档。"""

TEXT = {"type": "string"}
FLAG = {"type": "boolean"}
PATHS = {"type": "array", "items": TEXT, "uniqueItems": True, "minItems": 1}


def spec(summary, required=(), *, remote=False, **properties):
    properties = {key: {**rule, **({"minLength": 1} if key in required and rule["type"] == "string" else {})}
                  for key, rule in properties.items()}
    return {"summary": summary, "remoteWrite": remote, "args": {
        "type": "object", "additionalProperties": False,
        "required": list(required), "properties": properties,
    }}


COMMANDS = {
    "self_update_check": spec("检查工坊自身的独立魔搭更新源", startup=FLAG),
    "self_update_download": spec("下载工坊自身的最新便携更新包"),
    "self_update_defer": spec("将已下载的工坊更新安排到下次启动安装"),
    "bootstrap": spec("读取配置、环境、凭据、构建标记及恢复记录"),
    "save_settings": spec("保存普通配置，不接受密钥", **{k: TEXT for k in (
        "oldPath", "newPath", "outputDir", "exclude", "baseVersion", "version", "notes",
        "gitPath", "targetPath", "targetBaseVersion", "trustedPublicKey")}),
    "connection": spec("检查固定魔搭仓库和 Git 环境"),
    "history": spec("读取正式 V1 和工坊 V2 发布历史"),
    "release_versions": spec("实时读取魔搭上一版本及自动递增的新版本建议"),
    "scan": spec("按内容哈希比对两个目录", ("oldPath", "newPath"), oldPath=TEXT, newPath=TEXT, exclude=TEXT),
    "pack": spec("生成 V2 增量包，无需签名密钥；省略baseVersion自动读取云端，省略version自动递增", ("scanId", "selectedPaths", "notes", "outputDir"),
                 scanId=TEXT, selectedPaths=PATHS, baseVersion=TEXT, version=TEXT, notes=TEXT, outputDir=TEXT, allowDelete=FLAG, autoBaseVersion=FLAG),
    "verify_package": spec("校验本地 V2 清单及文件哈希，不检查签名", artifactId=TEXT, packagePath=TEXT),
    "test_update": spec("复制基准到隔离目录，实际应用 V2 更新并验证文件结果，不检查签名", ("basePath",),
                        artifactId=TEXT, packagePath=TEXT, basePath=TEXT, baseVersion=TEXT),
    "publish": spec("仅需Token发布正式启动器V1游戏包/五份索引，匿名回读验证", ("artifactId",), remote=True, artifactId=TEXT),
    "repair_publication": spec("将固定仓库已发布 V2 版本补发到正式启动器，不改变版本号或 V2 信任", ("version",), remote=True, version=TEXT),
    "preview_withdrawal": spec("预览正式 V1 下架范围及索引 revision", ("version",), version=TEXT),
    "withdraw_official": spec("按预览 revision 下架正式 V1 版本链后缀", ("version", "revision"),
                              remote=True, version=TEXT, revision=TEXT),
    "download_update": spec("下载指定协议的更新包及配套元数据", ("version", "outputDir"),
                            version=TEXT, outputDir=TEXT, schemaVersion={"type": "integer", "enum": [1, 2]}),
    "export_record": spec("导出指定版本的公开发布记录", ("version", "path"), version=TEXT, path=TEXT,
                          schemaVersion={"type": "integer", "enum": [1, 2]}),
    "receiver_check": spec("检查本地目录的正式V1游戏更新链，无需公钥", targetPath=TEXT, baseVersion=TEXT),
    "receive": spec("从固定正式源下载并应用V1更新链，无需公钥", targetPath=TEXT, baseVersion=TEXT),
    "offline_apply": spec("应用本地 V2 ZIP 到指定接收目录", ("packagePath",), packagePath=TEXT, targetPath=TEXT, baseVersion=TEXT),
    "recover": spec("恢复中断的本地更新事务", targetPath=TEXT),
    "save_token": spec("保存魔搭凭据，只返回是否配置", ("token",), token=TEXT,
                       kind={"type": "string", "enum": ["accessToken", "gitToken"]}, username=TEXT),
    "import_token": spec("从本机文件导入魔搭凭据", ("path",), path=TEXT),
    "use_local_token": spec("导入当前 Windows 用户已有的魔搭 Git 凭据"),
    "clear_token": spec("清除工坊保存的魔搭凭据"),
    "export_public": spec("导出发布公钥到新文件", ("path",), path=TEXT),
    "import_public": spec("导入接收验证公钥", ("path",), path=TEXT),
    "backup_signing": spec("备份签名私钥到本机新文件，HTTP 不返回私钥", ("path",), path=TEXT),
    "import_signing": spec("从本机备份导入签名私钥", ("path",), path=TEXT),
}
for name in ("verify_package", "test_update"):
    COMMANDS[name]["args"]["oneOf"] = [
        {"required": ["artifactId"], "not": {"required": ["packagePath"]}},
        {"required": ["packagePath"], "not": {"required": ["artifactId"]}},
    ]


COMMANDS["pack_and_publish"] = spec("自动保存并校验更新包后发布；传artifactId可重试已有包", remote=True,
    **COMMANDS["pack"]["args"]["properties"], artifactId=TEXT)
COMMANDS["pack_and_publish"]["args"]["oneOf"] = [
    {"required": COMMANDS["pack"]["args"]["required"], "not": {"required": ["artifactId"]}},
    {"required": ["artifactId"], "not": {"anyOf": [{"required": [key]} for key in COMMANDS["pack"]["args"]["properties"]]}},
]


def validate_request(body):
    if not isinstance(body, dict) or set(body) - {"command", "args"}:
        raise ValueError("请求应仅包含 command 和 args。")
    name, args = body.get("command"), body.get("args", {})
    if not isinstance(name, str) or name not in COMMANDS:
        raise ValueError("未知命令；请读取 /v1/commands。")
    schema = COMMANDS[name]["args"]
    if not isinstance(args, dict) or set(args) - set(schema["properties"]):
        raise ValueError("args 含不支持的字段；仓库已固定，不接受 repoId。")
    if any(k not in args for k in schema["required"]):
        raise ValueError("缺少必要参数：" + ", ".join(k for k in schema["required"] if k not in args))
    for key, value in args.items():
        rule = schema["properties"][key]
        valid = {"string": isinstance(value, str), "boolean": type(value) is bool,
                 "array": isinstance(value, list), "integer": type(value) is int}[rule["type"]]
        if not valid or ("enum" in rule and value not in rule["enum"]):
            raise ValueError(f"参数 {key} 的类型或取值无效。")
        if rule["type"] == "array" and (not value or any(not isinstance(x, str) for x in value)
                                        or len(set(value)) != len(value)):
            raise ValueError(f"参数 {key} 必须是非空且不重复的字符串数组。")
        if key in schema["required"] and isinstance(value, str) and not value.strip():
            raise ValueError(f"参数 {key} 不能为空。")
    if name in ("verify_package", "test_update") and bool(args.get("artifactId")) == bool(args.get("packagePath")):
        raise ValueError("artifactId 与 packagePath 必须且只能填写一个。")
    if name == "pack_and_publish":
        if args.get("artifactId"):
            if set(args) != {"artifactId"}:
                raise ValueError("重试发布只需传artifactId，不应同时传打包参数。")
        elif any(key not in args or not args[key] for key in COMMANDS["pack"]["args"]["required"]):
            raise ValueError("请提供完整打包参数，或仅传artifactId重试发布。")
    return name, args


def openapi(base_url="http://127.0.0.1:1439"):
    response = {"description": "JSON 响应"}
    auth = [{"BearerAuth": []}]
    schemas = []
    for name, command in COMMANDS.items():
        schemas.append({"type": "object", "additionalProperties": False, "required": ["command"],
                        "properties": {"command": {"type": "string", "enum": [name]}, "args": command["args"]},
                        "description": command["summary"]})
        schemas[-1]["required"] += ["args"] if command["args"]["required"] else []
    job_parameter = {"name": "jobId", "in": "path", "required": True,
                     "schema": {"type": "string", "pattern": "^[a-f0-9]{32}$"}}
    return {
        "openapi": "3.1.0", "info": {"title": "远航更新工坊智能体 API", "version": "1.0.0"},
        "servers": [{"url": base_url}], "security": auth,
        "components": {"securitySchemes": {"BearerAuth": {"type": "http", "scheme": "bearer"}}},
        "paths": {
            "/v1/health": {"get": {"summary": "健康状态及当前任务", "responses": {"200": response}}},
            "/v1/commands": {"get": {"summary": "命令及参数契约", "responses": {"200": response}}},
            "/v1/openapi.json": {"get": {"summary": "本 OpenAPI 文档", "responses": {"200": response}}},
            "/v1/jobs": {
                "get": {"summary": "最近 100 个任务（不含参数和事件）", "responses": {"200": response}},
                "post": {"summary": "提交异步任务；发布、打包并发布、下架必须提供幂等键",
                         "parameters": [{"name": "Idempotency-Key", "in": "header", "schema": {"type": "string", "maxLength": 128}}],
                         "requestBody": {"required": True, "content": {"application/json": {"schema": {"oneOf": schemas}}}},
                         "responses": {str(c): response for c in (202, 400, 401, 403, 409, 413, 422)}},
            },
            "/v1/jobs/{jobId}": {"get": {"summary": "查询任务、结果和增量事件", "parameters": [job_parameter,
                {"name": "after", "in": "query", "schema": {"type": "integer", "minimum": 0}}], "responses": {"200": response, "404": response}}},
            "/v1/jobs/{jobId}/cancel": {"post": {"summary": "请求安全取消；提交阶段可能继续收尾", "parameters": [job_parameter], "responses": {"202": response, "404": response}}},
            "/v1/shutdown": {"post": {"summary": "空闲时关闭 API 服务", "responses": {"200": response, "409": response}}},
        },
    }
