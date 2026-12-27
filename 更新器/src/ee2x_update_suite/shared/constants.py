from __future__ import annotations

ROOT_DIR_NAME = "Empire Earth II"
LAUNCHER_DIR_NAME = "地球帝国二代远航版启动器"
LAUNCHER_PUBLIC_DEFAULTS_DIR_NAME = "Defaults"
LAUNCHER_PUBLIC_DEFAULTS_FILE_NAME = "launcher-public.json"
PACKAGE_SCOPE_GAME = "game"
PACKAGE_SCOPE_LAUNCHER = "launcher"
PACKAGE_SCOPE_ALL = "all"
DEFAULT_CHANNEL = "stable"
DEFAULT_MOD_BACKEND_ID = "mod"
DEFAULT_MOD_BACKEND_NAME = "魔改版"
DEFAULT_MOD_BACKEND_URL = "http://115.231.35.105:3010"
DEFAULT_YUANHANG_BACKEND_ID = "yuanhang"
DEFAULT_YUANHANG_BACKEND_NAME = "远航版"
DEFAULT_YUANHANG_BACKEND_URL = "http://115.231.35.105:3014"
SCHEMA_VERSION = 1
LATEST_FILE_NAME = "latest.json"
RELEASE_MANIFEST_NAME = "release-manifest.json"
RELEASE_NOTES_NAME = "release-notes.txt"
RELEASE_STATE_NAME = "release-state.json"
APPLY_HISTORY_NAME = "apply-history.json"
LAST_UPDATER_RESULT_NAME = "last-updater-result.json"
LAST_UPDATER_LOG_NAME = "last-updater-log.txt"
APPLY_MODE_OVERLAY = "overlay"
TEMP_SUFFIX = ".ee2x_tmp"
BUNDLE_FORMAT = "ee2x-release-bundle"
BUNDLE_VERSION = 1

PROTECTED_RELATIVE_PATHS: list[str] = []

BLOCKED_SELECTION_PREFIXES: list[str] = []

PUBLIC_LAUNCHER_DEFAULTS_RELATIVE_PATH = f"{LAUNCHER_DIR_NAME}/{LAUNCHER_PUBLIC_DEFAULTS_DIR_NAME}/{LAUNCHER_PUBLIC_DEFAULTS_FILE_NAME}"

UP_FROZEN_PATTERNS: list[str] = []

UP_TEXT_SYNC_GROUP = [
    "EE2X_db/Text/dbtext_enums*.utf8",
    "EE2X_db/Text/dbtext_cheats.utf8",
    "zips/dbtext_cheats.utf8",
    "Unofficial Patch Files/EXEGeneratorData/TextsSource.txt",
]

SENSITIVE_SYNC_PATTERNS = list(UP_TEXT_SYNC_GROUP)

MIXED_DATABASE_RULE = {
    "loosePrefix": "EE2X_db",
    "zipPath": "zips_ee2x/EE2X_db.zip",
}

GAME_RELEASE_WHITELIST = [
    "zips_ee2x/EE2X_db.zip",
]
