from __future__ import annotations

from pathlib import Path
from typing import Any

from .hash_utils import sha256_file
from .path_utils import normalize_relpath, path_is_within_prefixes


def _scan_root_files(root: Path) -> dict[str, Path]:
    files: dict[str, Path] = {}
    for candidate in sorted(root.rglob("*")):
        if not candidate.is_file():
            continue
        relative_path = normalize_relpath(candidate.relative_to(root).as_posix())
        if relative_path:
            files[relative_path] = candidate
    return files


def compare_roots(
    *,
    old_root: Path,
    new_root: Path,
    ignore_prefixes: list[str] | None = None,
) -> dict[str, Any]:
    old_root = old_root.resolve()
    new_root = new_root.resolve()
    if not old_root.is_dir():
        raise RuntimeError(f"旧版根目录不存在: {old_root}")
    if not new_root.is_dir():
        raise RuntimeError(f"新版根目录不存在: {new_root}")
    if old_root == new_root:
        raise RuntimeError("旧版根目录和新版根目录不能相同。")

    normalized_ignore_prefixes = sorted(
        {
            normalized
            for item in (ignore_prefixes or [])
            if (normalized := normalize_relpath(item))
        }
    )
    old_files = _scan_root_files(old_root)
    new_files = _scan_root_files(new_root)

    ignored_protected_paths: set[str] = set()
    added_paths: list[str] = []
    modified_paths: list[str] = []
    deleted_candidate_paths: list[str] = []
    hash_cache: dict[str, str] = {}

    def cached_hash(path: Path) -> str:
        key = str(path)
        cached = hash_cache.get(key)
        if cached is None:
            cached = sha256_file(path)
            hash_cache[key] = cached
        return cached

    for relative_path in sorted(set(old_files) | set(new_files)):
        if path_is_within_prefixes(relative_path, normalized_ignore_prefixes):
            ignored_protected_paths.add(relative_path)
            continue

        old_path = old_files.get(relative_path)
        new_path = new_files.get(relative_path)
        if old_path is None:
            added_paths.append(relative_path)
            continue
        if new_path is None:
            deleted_candidate_paths.append(relative_path)
            continue
        if old_path.stat().st_size != new_path.stat().st_size:
            modified_paths.append(relative_path)
            continue
        if cached_hash(old_path) != cached_hash(new_path):
            modified_paths.append(relative_path)

    selection_paths = sorted(set(added_paths + modified_paths))
    ignored_paths = sorted(ignored_protected_paths)
    return {
        "ok": True,
        "oldRoot": str(old_root),
        "newRoot": str(new_root),
        "selectionPaths": selection_paths,
        "addedPaths": added_paths,
        "modifiedPaths": modified_paths,
        "deletedCandidatePaths": deleted_candidate_paths,
        "ignoredProtectedPaths": ignored_paths,
        "counts": {
            "selection": len(selection_paths),
            "added": len(added_paths),
            "modified": len(modified_paths),
            "deletedCandidate": len(deleted_candidate_paths),
            "ignoredProtected": len(ignored_paths),
        },
    }
