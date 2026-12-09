"""使用文件哈希和文件事务，在隔离副本上测试 V2 更新包。"""
import os
import shutil
import uuid
from pathlib import Path

from publishing import artifact_record, validate_zip
from receiving import apply_bundle, verify_snapshot
from runtime import atomic_json, directory, is_link, public_key, read_json, verify_signed


def bundle(ctx, args):
    if bool(args.get("artifactId")) == bool(args.get("packagePath")):
        raise ValueError("artifactId 与 packagePath 必须且只能填写一个。")
    if args.get("artifactId"):
        record, _, manifest = artifact_record(ctx, args["artifactId"])
        package = Path(record["localDir"]) / "game-update.zip"
    else:
        package = Path(args["packagePath"])
        directory(package.parent)
        if not package.is_absolute() or not package.is_file() or is_link(package):
            raise ValueError("请选择有效的本地 V2 ZIP。")
        metadata = package.with_suffix(".manifest.json")
        if not metadata.is_file():
            metadata = package.parent / "manifest.json"
        if not metadata.is_file() or is_link(metadata):
            raise ValueError("缺少配套 V2 manifest 文件。")
        manifest = read_json(metadata)
    key = ""
    validate_zip(ctx, package, manifest)
    if manifest.get("schemaVersion") != 2 or "baseSnapshot" not in manifest or "snapshot" not in manifest:
        raise ValueError("测试只支持含完整基准快照的 V2 增量包。")
    return package, manifest, key


def verify_package(ctx, args):
    package, manifest, _ = bundle(ctx, args)
    return {"passed": True, "protocol": "game-v2", "version": manifest["version"],
            "baseVersion": manifest["baseVersion"], "packagePath": str(package),
            "packageSha256": manifest["packageSha256"], "files": len(manifest["files"]),
            "deleted": len(manifest.get("deleteList", []))}


def test_update(ctx, args):
    package, manifest, key = bundle(ctx, args)
    baseline = directory(args["basePath"])
    tests = directory(ctx.root / "api-tests", create=True)
    if baseline == tests or baseline in tests.parents or tests in baseline.parents:
        raise ValueError("基准目录不能与工坊隔离测试目录重叠。")
    verify_snapshot(ctx, baseline, manifest["baseSnapshot"], "核对测试基准")
    run = tests / uuid.uuid4().hex
    target = directory(run / "game", create=True)
    try:
        # 不跟随链接，不执行游戏；按块复制，允许大型游戏副本中途取消。
        for folder, dirs, files in os.walk(baseline, followlinks=False):
            ctx.check_cancel()
            source_dir = Path(folder)
            for name in dirs + files:
                if is_link(source_dir / name):
                    raise ValueError("测试基准包含链接或重解析点，已停止复制。")
            dest = target / source_dir.relative_to(baseline)
            dest.mkdir(parents=True, exist_ok=True)
            for name in files:
                ctx.progress("复制隔离测试基准", 0, path=(source_dir / name).relative_to(baseline).as_posix())
                with (source_dir / name).open("rb") as source, (dest / name).open("xb") as output:
                    while block := source.read(1024 * 1024):
                        ctx.check_cancel()
                        output.write(block)
                shutil.copystat(source_dir / name, dest / name)
        result = apply_bundle(ctx, target, package, manifest,
                              initial_base=args.get("baseVersion") or manifest["baseVersion"], trusted_key=key)
        report = {"passed": True, "protocol": "game-v2", "sourceBasePath": str(baseline),
                  "testDirectory": str(run), "sourceUnchanged": True, **result}
        atomic_json(run / "report.json", report)
        return report
    except BaseException:
        # 保留失败现场和事务，由既有 recover 处理，不删除用户基准目录。
        atomic_json(run / "report.json", {"passed": False, "testDirectory": str(run)})
        raise
