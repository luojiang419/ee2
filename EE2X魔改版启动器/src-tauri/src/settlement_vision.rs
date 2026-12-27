use super::*;
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use reqwest::multipart::{Form, Part};
use std::collections::HashSet;
use tauri::{
    utils::config::WebviewUrl, webview::{PageLoadEvent, WebviewWindow, WebviewWindowBuilder},
    PhysicalPosition, PhysicalSize, Position, Size, Url,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const DATA_DIR: &str = "data";

const SETTLEMENT_DATA_DIR: &str = "settlement";
const SETTLEMENT_SCREENSHOT_DIR: &str = "screenshots";
const SETTLEMENT_CSV_DIR: &str = "csv";
const SETTLEMENT_RECORD_DIR: &str = "records";
const SETTLEMENT_VISION_HOTKEY_EVENT: &str = "settlement-vision-hotkey";
const CAPTURE_FEEDBACK_WINDOW_LABEL: &str = "capture-feedback";
const CAPTURE_FEEDBACK_FLASH_MS: u64 = 160;

#[derive(Default)]
pub(super) struct VisionShortcutState {
    current: Mutex<Option<Shortcut>>,
}

#[derive(Default)]
pub(super) struct CaptureFeedbackState {
    sequence: Mutex<u64>,
}


#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct SettlementPlayer {
    #[serde(deserialize_with = "deserialize_i64ish")]
    id: i64,
    #[serde(deserialize_with = "deserialize_stringish")]
    username: String,
    #[serde(deserialize_with = "deserialize_stringish")]
    avatar: String,
    #[serde(alias = "combat_power", deserialize_with = "deserialize_i64ish")]
    combat_power: i64,
    #[serde(alias = "rank_tier", deserialize_with = "deserialize_stringish")]
    rank_tier: String,
    #[serde(deserialize_with = "deserialize_i64ish")]
    wins: i64,
    #[serde(deserialize_with = "deserialize_i64ish")]
    losses: i64,
    remark: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
pub(super) struct SettlementPlayersResponse {
    users: Vec<SettlementPlayer>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct SettlementNameAliasUser {
    #[serde(deserialize_with = "deserialize_i64ish")]
    id: i64,
    #[serde(deserialize_with = "deserialize_stringish")]
    username: String,
    #[serde(deserialize_with = "deserialize_stringish")]
    avatar: String,
    #[serde(alias = "combat_power", deserialize_with = "deserialize_i64ish")]
    combat_power: i64,
    #[serde(alias = "rank_tier", deserialize_with = "deserialize_stringish")]
    rank_tier: String,
    remark: Option<String>,
    #[serde(
        alias = "name_aliases",
        deserialize_with = "deserialize_string_listish"
    )]
    name_aliases: Vec<String>,
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
pub(super) struct SettlementNameAliasesResponse {
    users: Vec<SettlementNameAliasUser>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct SettlementTier {
    #[serde(deserialize_with = "deserialize_i64ish")]
    id: i64,
    #[serde(deserialize_with = "deserialize_stringish")]
    name: String,
    #[serde(deserialize_with = "deserialize_stringish")]
    color: String,
    #[serde(alias = "bg_color", deserialize_with = "deserialize_stringish")]
    bg_color: String,
    #[serde(alias = "border_color", deserialize_with = "deserialize_stringish")]
    border_color: String,
    #[serde(alias = "order_index", deserialize_with = "deserialize_i64ish")]
    order_index: i64,
    #[serde(deserialize_with = "deserialize_stringish")]
    range: String,
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
pub(super) struct SettlementTiersResponse {
    tiers: Vec<SettlementTier>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct SettlementRecordPayload {
    winner: String,
    red_team: Vec<SettlementPlayer>,
    blue_team: Vec<SettlementPlayer>,
    duration: i64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub(super) struct VisionCaptureResult {
    width: u32,
    height: u32,
    png_base64: String,
    captured_at: String,
    monitor_name: Option<String>,
    screenshot_path: String,
    screenshot_file: String,
    data_root: String,
}

#[derive(Debug, Serialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct UnparsedSettlementScreenshotSummary {
    path: String,
    file: String,
    created_at: String,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct VisionCaptureOptions {
    show_feedback: bool,
}

impl Default for VisionCaptureOptions {
    fn default() -> Self {
        Self {
            show_feedback: true,
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct CaptureFeedbackTarget {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

#[derive(Debug, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct VisionRecognizePayload {
    api_url: String,
    api_key: String,
    model: String,
    png_base64: String,
    width: u32,
    height: u32,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct VisionBattlePlayer {
    #[serde(deserialize_with = "deserialize_stringish")]
    name: String,
    #[serde(deserialize_with = "deserialize_stringish")]
    team: String,
    #[serde(deserialize_with = "deserialize_stringish")]
    result: String,
    #[serde(alias = "game_score", deserialize_with = "deserialize_option_i64ish")]
    game_score: Option<i64>,
    #[serde(alias = "empire_score", deserialize_with = "deserialize_option_i64ish")]
    empire_score: Option<i64>,
    #[serde(
        alias = "economy_score",
        deserialize_with = "deserialize_option_i64ish"
    )]
    economy_score: Option<i64>,
    #[serde(
        alias = "military_score",
        deserialize_with = "deserialize_option_i64ish"
    )]
    military_score: Option<i64>,
    #[serde(alias = "total_score", deserialize_with = "deserialize_option_i64ish")]
    total_score: Option<i64>,
    #[serde(deserialize_with = "deserialize_option_f64ish")]
    confidence: Option<f64>,
    warnings: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct VisionBattleResult {
    duration: String,
    #[serde(
        alias = "duration_seconds",
        deserialize_with = "deserialize_option_i64ish"
    )]
    duration_seconds: Option<i64>,
    players: Vec<VisionBattlePlayer>,
    #[serde(deserialize_with = "deserialize_f64ish")]
    confidence: f64,
    warnings: Vec<String>,
    raw_text: Option<String>,
}

#[derive(Debug, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct VisionBattleSubmitPayload {
    server_url: String,
    csv: String,
    csv_file: String,
    target_match_id: Option<i64>,
}

#[derive(Debug, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct VisionArchiveCsvPayload {
    csv: String,
    csv_file: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub(super) struct VisionArchiveCsvResult {
    csv_path: String,
    csv_file: String,
    saved_at: String,
    data_root: String,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct SettlementVisionRecognitionSummary {
    duration: String,
    confidence: f64,
    player_count: usize,
    warnings: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct SettlementVisionLastSubmit {
    submitted_at: String,
    success: bool,
    duplicate: bool,
    message: String,
    matched: Option<i64>,
    total: Option<i64>,
    unmatched: Vec<String>,
    match_id: Option<i64>,
}

const SETTLEMENT_RECORD_STATUS_PENDING_REVIEW: &str = "pending_review";
const SETTLEMENT_RECORD_STATUS_SUBMITTED: &str = "submitted";
const SETTLEMENT_RECORD_STATUS_SUBMIT_FAILED: &str = "submit_failed";

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct SettlementVisionRecordManifest {
    id: String,
    created_at: String,
    updated_at: String,
    legacy_imported: bool,
    screenshot_path: String,
    screenshot_file: String,
    csv_path: String,
    csv_file: String,
    default_csv: String,
    status: String,
    recognition_summary: SettlementVisionRecognitionSummary,
    last_submit: Option<SettlementVisionLastSubmit>,
}

#[derive(Debug, Serialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct SettlementVisionRecordSummary {
    id: String,
    created_at: String,
    updated_at: String,
    legacy_imported: bool,
    screenshot_path: String,
    screenshot_file: String,
    csv_path: String,
    csv_file: String,
    status: String,
    recognition_summary: SettlementVisionRecognitionSummary,
    last_submit: Option<SettlementVisionLastSubmit>,
}

#[derive(Debug, Serialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct SettlementVisionRecordDetail {
    id: String,
    created_at: String,
    updated_at: String,
    legacy_imported: bool,
    screenshot_path: String,
    screenshot_file: String,
    csv_path: String,
    csv_file: String,
    default_csv: String,
    csv: String,
    status: String,
    recognition_summary: SettlementVisionRecognitionSummary,
    last_submit: Option<SettlementVisionLastSubmit>,
}

#[derive(Debug, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct SettlementVisionRecordSavePayload {
    id: String,
    created_at: String,
    legacy_imported: bool,
    screenshot_path: String,
    screenshot_file: String,
    csv_path: String,
    csv_file: String,
    csv: String,
    default_csv: String,
    status: String,
    recognition_summary: SettlementVisionRecognitionSummary,
    last_submit: Option<SettlementVisionLastSubmit>,
}

#[derive(Debug, Clone)]
pub(super) struct SettlementVisionRecordIndexed {
    manifest_path: Option<PathBuf>,
    csv_fs_path: Option<PathBuf>,
    screenshot_fs_path: Option<PathBuf>,
    detail: SettlementVisionRecordDetail,
}


fn settlement_data_root<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    Ok(app_data_dir(app)?.join(DATA_DIR).join(SETTLEMENT_DATA_DIR))
}

fn ensure_settlement_data_dirs<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    let root = settlement_data_root(app)?;
    fs::create_dir_all(root.join(SETTLEMENT_SCREENSHOT_DIR))?;
    fs::create_dir_all(root.join(SETTLEMENT_CSV_DIR))?;
    fs::create_dir_all(root.join(SETTLEMENT_RECORD_DIR))?;
    Ok(root)
}

fn dated_settlement_data_dir<R: Runtime>(
    app: &AppHandle<R>,
    kind: &str,
) -> Result<(PathBuf, PathBuf)> {
    let root = ensure_settlement_data_dirs(app)?;
    let date = Local::now().format("%Y-%m-%d").to_string();
    let dir = root.join(kind).join(date);
    fs::create_dir_all(&dir)?;
    Ok((root, dir))
}

fn settlement_file_timestamp() -> String {
    Local::now().format("%Y%m%d-%H%M%S%3f").to_string()
}

fn settlement_records_root<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    let root = ensure_settlement_data_dirs(app)?;
    let records_root = root.join(SETTLEMENT_RECORD_DIR);
    fs::create_dir_all(&records_root)?;
    Ok(records_root)
}

fn settlement_date_dir_from_created_at(created_at: &str) -> String {
    chrono::DateTime::parse_from_rfc3339(created_at)
        .map(|value| value.with_timezone(&Local).format("%Y-%m-%d").to_string())
        .unwrap_or_else(|_| Local::now().format("%Y-%m-%d").to_string())
}

fn settlement_path_for_date<R: Runtime>(
    app: &AppHandle<R>,
    kind: &str,
    created_at: &str,
) -> Result<PathBuf> {
    let root = ensure_settlement_data_dirs(app)?;
    let dir = root
        .join(kind)
        .join(settlement_date_dir_from_created_at(created_at));
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

fn settlement_manifest_path<R: Runtime>(
    app: &AppHandle<R>,
    created_at: &str,
    record_id: &str,
) -> Result<PathBuf> {
    let dir = settlement_path_for_date(app, SETTLEMENT_RECORD_DIR, created_at)?;
    let fallback_stem = format!("ee2x-settlement-record-{}", settlement_file_timestamp());
    let file_name = sanitize_data_file_name(record_id, &fallback_stem, "json");
    Ok(dir.join(file_name))
}

fn sanitize_data_file_name(raw: &str, fallback_stem: &str, extension: &str) -> String {
    let candidate = Path::new(raw.trim())
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_default();
    let base = if candidate.trim().is_empty() {
        format!("{fallback_stem}.{}", extension.trim_start_matches('.'))
    } else {
        candidate
    };
    let mut cleaned = base
        .chars()
        .map(|ch| match ch {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            ch if ch.is_control() => '_',
            ch => ch,
        })
        .collect::<String>()
        .trim()
        .trim_matches('.')
        .to_string();
    let suffix = format!(".{}", extension.trim_start_matches('.'));
    if cleaned.is_empty() {
        cleaned = format!("{fallback_stem}{suffix}");
    }
    if !cleaned.to_ascii_lowercase().ends_with(&suffix) {
        cleaned.push_str(&suffix);
    }
    cleaned
}

fn sanitize_settlement_record_id(raw: &str) -> String {
    let fallback_stem = format!("ee2x-settlement-record-{}", settlement_file_timestamp());
    let file_name = sanitize_data_file_name(raw, &fallback_stem, "json");
    Path::new(&file_name)
        .file_stem()
        .map(|value| value.to_string_lossy().to_string())
        .filter(|value| !value.trim().is_empty())
        .unwrap_or(fallback_stem)
}

fn settlement_file_modified_at(path: &Path) -> Option<chrono::DateTime<Utc>> {
    let modified = fs::metadata(path).ok()?.modified().ok()?;
    Some(chrono::DateTime::<Utc>::from(modified))
}

fn settlement_file_created_at_string(path: &Path) -> String {
    settlement_file_modified_at(path)
        .map(|value| value.to_rfc3339())
        .unwrap_or_else(|| Utc::now().to_rfc3339())
}

fn settlement_csv_duration_and_player_count(csv: &str) -> (String, usize) {
    let normalized = csv.replace("\r\n", "\n");
    let lines = normalized
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>();
    let duration = lines
        .first()
        .and_then(|line| line.split_once(','))
        .map(|(_, value)| value.trim().trim_matches('"').to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "00:00:00".into());
    let player_count = lines.len().saturating_sub(2);
    (duration, player_count)
}

fn normalize_settlement_recognition_summary(
    summary: &SettlementVisionRecognitionSummary,
    csv: &str,
    legacy_imported: bool,
) -> SettlementVisionRecognitionSummary {
    let (duration, player_count) = settlement_csv_duration_and_player_count(csv);
    SettlementVisionRecognitionSummary {
        duration: if summary.duration.trim().is_empty() {
            duration
        } else {
            summary.duration.trim().to_string()
        },
        confidence: summary.confidence.clamp(0.0, 1.0),
        player_count: if summary.player_count == 0 {
            player_count
        } else {
            summary.player_count
        },
        warnings: if summary.warnings.is_empty() && legacy_imported {
            vec!["历史旧记录：识别摘要已按本地 CSV 推断。".into()]
        } else {
            summary.warnings.clone()
        },
    }
}

fn normalize_settlement_record_status(
    status: &str,
    last_submit: Option<&SettlementVisionLastSubmit>,
) -> String {
    let normalized = status.trim();
    if normalized == SETTLEMENT_RECORD_STATUS_PENDING_REVIEW
        || normalized == SETTLEMENT_RECORD_STATUS_SUBMITTED
        || normalized == SETTLEMENT_RECORD_STATUS_SUBMIT_FAILED
    {
        return normalized.to_string();
    }
    match last_submit {
        Some(value) if value.success || value.duplicate => SETTLEMENT_RECORD_STATUS_SUBMITTED.into(),
        Some(_) => SETTLEMENT_RECORD_STATUS_SUBMIT_FAILED.into(),
        None => SETTLEMENT_RECORD_STATUS_PENDING_REVIEW.into(),
    }
}

fn read_settlement_record_csv(manifest: &SettlementVisionRecordManifest) -> String {
    let csv_path = normalize_path(&manifest.csv_path);
    if !csv_path.trim().is_empty() {
        let path = PathBuf::from(&csv_path);
        if path.is_file() {
            if let Ok(content) = fs::read_to_string(&path) {
                return content;
            }
        }
    }
    manifest.default_csv.clone()
}

fn build_settlement_record_indexed(
    manifest_path: Option<PathBuf>,
    csv_fs_path: Option<PathBuf>,
    screenshot_fs_path: Option<PathBuf>,
    manifest: SettlementVisionRecordManifest,
    csv: String,
) -> SettlementVisionRecordIndexed {
    SettlementVisionRecordIndexed {
        manifest_path,
        csv_fs_path,
        screenshot_fs_path,
        detail: manifest.to_detail(csv),
    }
}

fn load_manifest_record(path: &Path) -> Option<SettlementVisionRecordIndexed> {
    let mut manifest = read_json::<SettlementVisionRecordManifest>(path).ok()?;
    manifest.id = sanitize_settlement_record_id(&manifest.id);
    manifest.screenshot_path = normalize_path(&manifest.screenshot_path);
    manifest.csv_path = normalize_path(&manifest.csv_path);
    if manifest.screenshot_file.trim().is_empty() {
        manifest.screenshot_file = Path::new(&manifest.screenshot_path)
            .file_name()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_default();
    }
    if manifest.csv_file.trim().is_empty() {
        manifest.csv_file = Path::new(&manifest.csv_path)
            .file_name()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_default();
    }
    let csv = read_settlement_record_csv(&manifest);
    manifest.recognition_summary = normalize_settlement_recognition_summary(
        &manifest.recognition_summary,
        &csv,
        manifest.legacy_imported,
    );
    manifest.last_submit = manifest.last_submit.take().map(|mut value| {
        value.message = value.message.trim().to_string();
        value.submitted_at = value.submitted_at.trim().to_string();
        value.match_id = value.match_id.filter(|match_id| *match_id > 0);
        value
    });
    manifest.status =
        normalize_settlement_record_status(&manifest.status, manifest.last_submit.as_ref());
    Some(build_settlement_record_indexed(
        Some(path.to_path_buf()),
        if manifest.csv_path.trim().is_empty() {
            None
        } else {
            Some(PathBuf::from(&manifest.csv_path))
        },
        if manifest.screenshot_path.trim().is_empty() {
            None
        } else {
            Some(PathBuf::from(&manifest.screenshot_path))
        },
        manifest,
        csv,
    ))
}

fn find_legacy_screenshot_for_csv<R: Runtime>(
    app: &AppHandle<R>,
    csv_path: &Path,
) -> Option<PathBuf> {
    let date_dir = csv_path
        .parent()?
        .file_name()?
        .to_string_lossy()
        .to_string();
    let screenshot_dir = settlement_data_root(app)
        .ok()?
        .join(SETTLEMENT_SCREENSHOT_DIR)
        .join(date_dir);
    if !screenshot_dir.is_dir() {
        return None;
    }

    let csv_modified = settlement_file_modified_at(csv_path);
    let mut candidates = fs::read_dir(screenshot_dir)
        .ok()?
        .filter_map(|entry| entry.ok().map(|item| item.path()))
        .filter(|path| {
            path.extension()
                .and_then(|value| value.to_str())
                .map(|value| value.eq_ignore_ascii_case("png"))
                .unwrap_or(false)
        })
        .collect::<Vec<_>>();
    candidates.sort();
    if candidates.is_empty() {
        return None;
    }

    if let Some(csv_modified) = csv_modified {
        candidates.into_iter().min_by_key(|path| {
            settlement_file_modified_at(path)
                .map(|value| (value - csv_modified).num_milliseconds().abs())
                .unwrap_or(i64::MAX)
        })
    } else {
        candidates.into_iter().next()
    }
}

fn build_legacy_record_indexed<R: Runtime>(
    app: &AppHandle<R>,
    csv_path: &Path,
) -> Option<SettlementVisionRecordIndexed> {
    let csv = fs::read_to_string(csv_path).ok()?;
    let created_at = settlement_file_created_at_string(csv_path);
    let screenshot_path = find_legacy_screenshot_for_csv(app, csv_path);
    let fallback_id = csv_path
        .file_stem()
        .map(|value| value.to_string_lossy().to_string())
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| format!("legacy-{}", settlement_file_timestamp()));
    let record_id = sanitize_settlement_record_id(&format!(
        "legacy-{}-{}",
        settlement_date_dir_from_created_at(&created_at),
        fallback_id
    ));
    let mut manifest = SettlementVisionRecordManifest {
        id: record_id,
        created_at: created_at.clone(),
        updated_at: created_at,
        legacy_imported: true,
        screenshot_path: screenshot_path
            .as_ref()
            .map(|value| normalize_path(&value.to_string_lossy()))
            .unwrap_or_default(),
        screenshot_file: screenshot_path
            .as_ref()
            .and_then(|value| value.file_name())
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_default(),
        csv_path: normalize_path(&csv_path.to_string_lossy()),
        csv_file: csv_path
            .file_name()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_default(),
        default_csv: csv.clone(),
        status: SETTLEMENT_RECORD_STATUS_PENDING_REVIEW.into(),
        recognition_summary: SettlementVisionRecognitionSummary::default(),
        last_submit: None,
    };
    manifest.recognition_summary =
        normalize_settlement_recognition_summary(&manifest.recognition_summary, &csv, true);
    Some(build_settlement_record_indexed(
        None,
        Some(csv_path.to_path_buf()),
        screenshot_path,
        manifest,
        csv,
    ))
}

fn is_png_file(path: &Path) -> bool {
    path.extension()
        .and_then(|value| value.to_str())
        .map(|value| value.eq_ignore_ascii_case("png"))
        .unwrap_or(false)
}

fn scan_settlement_vision_records<R: Runtime>(
    app: &AppHandle<R>,
) -> Result<Vec<SettlementVisionRecordIndexed>> {
    let records_root = settlement_records_root(app)?;
    let mut items = Vec::new();
    let mut referenced_csv = HashSet::new();

    if records_root.is_dir() {
        for entry in WalkDir::new(&records_root)
            .into_iter()
            .filter_map(Result::ok)
            .filter(|entry| entry.file_type().is_file())
        {
            let path = entry.path();
            let is_json = path
                .extension()
                .and_then(|value| value.to_str())
                .map(|value| value.eq_ignore_ascii_case("json"))
                .unwrap_or(false);
            if !is_json {
                continue;
            }
            if let Some(record) = load_manifest_record(path) {
                if let Some(csv_path) = record.csv_fs_path.as_ref() {
                    referenced_csv.insert(normalized_path_key_from_path(csv_path));
                }
                items.push(record);
            }
        }
    }

    let csv_root = settlement_data_root(app)?.join(SETTLEMENT_CSV_DIR);
    if csv_root.is_dir() {
        for entry in WalkDir::new(&csv_root)
            .into_iter()
            .filter_map(Result::ok)
            .filter(|entry| entry.file_type().is_file())
        {
            let path = entry.path();
            let is_csv = path
                .extension()
                .and_then(|value| value.to_str())
                .map(|value| value.eq_ignore_ascii_case("csv"))
                .unwrap_or(false);
            if !is_csv {
                continue;
            }
            let csv_key = normalized_path_key_from_path(path);
            if referenced_csv.contains(&csv_key) {
                continue;
            }
            if let Some(record) = build_legacy_record_indexed(app, path) {
                items.push(record);
            }
        }
    }

    items.sort_by(|left, right| {
        right
            .detail
            .created_at
            .cmp(&left.detail.created_at)
            .then_with(|| right.detail.id.cmp(&left.detail.id))
    });
    Ok(items)
}

fn scan_unparsed_settlement_screenshots<R: Runtime>(
    app: &AppHandle<R>,
) -> Result<Vec<UnparsedSettlementScreenshotSummary>> {
    let screenshot_root = settlement_data_root(app)?.join(SETTLEMENT_SCREENSHOT_DIR);
    let referenced_screenshots = scan_settlement_vision_records(app)?
        .into_iter()
        .filter_map(|record| {
            record
                .screenshot_fs_path
                .or_else(|| {
                    if record.detail.screenshot_path.trim().is_empty() {
                        None
                    } else {
                        Some(PathBuf::from(&record.detail.screenshot_path))
                    }
                })
                .map(|path| normalized_path_key_from_path(&path))
        })
        .collect::<HashSet<_>>();
    let mut items = Vec::new();

    if screenshot_root.is_dir() {
        for entry in WalkDir::new(&screenshot_root)
            .into_iter()
            .filter_map(Result::ok)
            .filter(|entry| entry.file_type().is_file())
        {
            let path = entry.path();
            if !is_png_file(path) {
                continue;
            }
            let path_key = normalized_path_key_from_path(path);
            if referenced_screenshots.contains(&path_key) {
                continue;
            }
            items.push(UnparsedSettlementScreenshotSummary {
                path: normalize_path(&path.to_string_lossy()),
                file: path
                    .file_name()
                    .map(|value| value.to_string_lossy().to_string())
                    .unwrap_or_default(),
                created_at: settlement_file_created_at_string(path),
            });
        }
    }

    items.sort_by(|left, right| {
        left.created_at
            .cmp(&right.created_at)
            .then_with(|| left.file.cmp(&right.file))
    });
    Ok(items)
}

fn find_settlement_vision_record<R: Runtime>(
    app: &AppHandle<R>,
    record_id: &str,
) -> Result<Option<SettlementVisionRecordIndexed>> {
    let target = record_id.trim();
    if target.is_empty() {
        return Ok(None);
    }
    Ok(scan_settlement_vision_records(app)?
        .into_iter()
        .find(|record| record.detail.id == target))
}


fn settlement_base_url(config: &AppConfig) -> Result<String, String> {
    let url = reqwest::Url::parse(config.settlement_server_url.trim())
        .map_err(|error| format!("解析游戏结算服务地址失败: {error}"))?;
    let host = url
        .host_str()
        .ok_or_else(|| "游戏结算服务地址缺少主机名".to_string())?;
    let scheme = url.scheme();
    let port = url
        .port()
        .map(|value| format!(":{value}"))
        .unwrap_or_default();
    Ok(format!("{scheme}://{host}{port}"))
}

fn settlement_player_to_backend(player: &SettlementPlayer) -> Value {
    json!({
        "id": player.id,
        "username": player.username,
        "avatar": player.avatar,
        "combat_power": player.combat_power,
        "rank_tier": player.rank_tier,
        "wins": player.wins,
        "losses": player.losses,
        "remark": player.remark,
    })
}

fn validate_settlement_payload(
    config: &AppConfig,
    payload: &SettlementRecordPayload,
) -> Result<(), String> {
    if !config.settlement_enabled {
        return Err("游戏结算未启用，请先在设置中开启。".into());
    }
    if payload.winner != "red" && payload.winner != "blue" {
        return Err("请选择红方胜利或蓝方胜利。".into());
    }

    let red_size = payload.red_team.len();
    let blue_size = payload.blue_team.len();
    if red_size < config.settlement_min_team_size || blue_size < config.settlement_min_team_size {
        return Err(format!(
            "每队至少需要 {} 名玩家。",
            config.settlement_min_team_size
        ));
    }
    if red_size > config.settlement_max_team_size || blue_size > config.settlement_max_team_size {
        return Err(format!(
            "每队最多允许 {} 名玩家。",
            config.settlement_max_team_size
        ));
    }
    if config.settlement_require_equal_teams && red_size != blue_size {
        return Err("当前设置要求红蓝双方人数相同。".into());
    }

    let mut seen = HashSet::new();
    for player in payload.red_team.iter().chain(payload.blue_team.iter()) {
        if player.id <= 0 {
            return Err("队伍中存在无效玩家。".into());
        }
        if !seen.insert(player.id) {
            return Err(format!("玩家 {} 已重复加入队伍。", player.username));
        }
    }
    Ok(())
}


#[tauri::command]
pub(super) async fn fetch_settlement_players(app: AppHandle) -> Result<Vec<SettlementPlayer>, String> {
    let config = load_config(&app).map_err(|e| e.to_string())?;
    let base_url = settlement_base_url(&config)?;
    let response: SettlementPlayersResponse = send_json_request(
        "游戏结算玩家列表",
        http_client().get(format!("{base_url}/api/admin/users")),
    )
    .await
    .map_err(|error| error.to_string())?;

    let mut users: Vec<SettlementPlayer> = response
        .users
        .into_iter()
        .filter(|player| player.id > 0 && !player.username.trim().is_empty())
        .collect();
    users.sort_by(|left, right| {
        right
            .combat_power
            .cmp(&left.combat_power)
            .then_with(|| left.username.cmp(&right.username))
    });
    Ok(users)
}

#[tauri::command]
pub(super) async fn fetch_settlement_name_aliases(
    app: AppHandle,
) -> Result<Vec<SettlementNameAliasUser>, String> {
    let config = load_config(&app).map_err(|e| e.to_string())?;
    let base_url = settlement_base_url(&config)?;
    let response: SettlementNameAliasesResponse = send_json_request(
        "游戏结算名称对照表",
        http_client().get(format!("{base_url}/api/admin/name-aliases")),
    )
    .await
    .map_err(|error| error.to_string())?;

    let mut users: Vec<SettlementNameAliasUser> = response
        .users
        .into_iter()
        .filter(|player| player.id > 0 && !player.username.trim().is_empty())
        .collect();
    users.sort_by(|left, right| {
        right
            .combat_power
            .cmp(&left.combat_power)
            .then_with(|| left.username.cmp(&right.username))
    });
    Ok(users)
}

#[tauri::command]
pub(super) async fn fetch_settlement_tiers(app: AppHandle) -> Result<Vec<SettlementTier>, String> {
    let config = load_config(&app).map_err(|e| e.to_string())?;
    let base_url = settlement_base_url(&config)?;
    let response: SettlementTiersResponse = send_json_request(
        "游戏结算段位列表",
        http_client().get(format!("{base_url}/api/tiers")),
    )
    .await
    .map_err(|error| error.to_string())?;

    let mut tiers = response.tiers;
    tiers.sort_by(|left, right| {
        left.order_index
            .cmp(&right.order_index)
            .then_with(|| left.name.cmp(&right.name))
    });
    Ok(tiers)
}

#[tauri::command]
pub(super) async fn record_settlement_match(
    app: AppHandle,
    mut payload: SettlementRecordPayload,
) -> Result<Value, String> {
    let config = load_config(&app).map_err(|e| e.to_string())?;
    payload.duration = payload.duration.max(0);
    validate_settlement_payload(&config, &payload)?;

    let base_url = settlement_base_url(&config)?;
    let request_body = json!({
        "winner": payload.winner,
        "redTeam": payload
            .red_team
            .iter()
            .map(settlement_player_to_backend)
            .collect::<Vec<_>>(),
        "blueTeam": payload
            .blue_team
            .iter()
            .map(settlement_player_to_backend)
            .collect::<Vec<_>>(),
        "duration": payload.duration,
    });

    send_json_request(
        "提交游戏结算",
        http_client()
            .post(format!("{base_url}/api/match/record"))
            .json(&request_body),
    )
    .await
    .map_err(|error| error.to_string())
}

fn normalize_http_endpoint(input: &str, label: &str) -> Result<String, String> {
    let trimmed = input.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err(format!("{label}不能为空。"));
    }
    let candidate = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("http://{trimmed}")
    };
    let url =
        reqwest::Url::parse(&candidate).map_err(|error| format!("解析{label}失败: {error}"))?;
    let host = url
        .host_str()
        .ok_or_else(|| format!("{label}缺少主机名。"))?;
    let scheme = url.scheme();
    if scheme != "http" && scheme != "https" {
        return Err(format!("{label}必须使用 http:// 或 https://。"));
    }
    let port = url
        .port()
        .map(|value| format!(":{value}"))
        .unwrap_or_default();
    Ok(format!("{scheme}://{host}{port}"))
}

fn truncate_http_body(text: &str) -> String {
    let trimmed = text.trim();
    if trimmed.chars().count() <= 360 {
        return trimmed.to_string();
    }
    format!("{}...", trimmed.chars().take(360).collect::<String>())
}

fn parse_duration_seconds(value: &str) -> Option<i64> {
    let parts = value
        .trim()
        .split(':')
        .map(|part| part.trim().parse::<i64>().ok())
        .collect::<Vec<_>>();
    match parts.as_slice() {
        [Some(hours), Some(minutes), Some(seconds)] => Some(hours * 3600 + minutes * 60 + seconds),
        [Some(minutes), Some(seconds)] => Some(minutes * 60 + seconds),
        _ => None,
    }
}

fn normalize_vision_team(value: &str) -> String {
    let lower = value.trim().to_ascii_lowercase();
    match lower.as_str() {
        "red" | "team1" | "红" | "红方" | "胜方红" => "red".into(),
        "blue" | "team2" | "蓝" | "蓝方" | "胜方蓝" => "blue".into(),
        _ => "unknown".into(),
    }
}

fn normalize_vision_result(value: &str) -> String {
    let lower = value.trim().to_ascii_lowercase();
    match lower.as_str() {
        "win" | "winner" | "won" | "victory" | "victorious" | "获胜" | "胜利" | "赢" => {
            "win".into()
        }
        "lose" | "loss" | "lost" | "defeat" | "落败" | "失败" | "输" => "lose".into(),
        "spectator" | "observer" | "观战" | "旁观" => "spectator".into(),
        _ => "unknown".into(),
    }
}

fn normalize_vision_result_payload(mut result: VisionBattleResult) -> VisionBattleResult {
    result.duration = result.duration.trim().to_string();
    if result.duration.is_empty() {
        result.duration = "00:00:00".into();
    }
    if result.duration_seconds.is_none() {
        result.duration_seconds = parse_duration_seconds(&result.duration);
    }
    result.confidence = result.confidence.clamp(0.0, 1.0);
    result.warnings = result
        .warnings
        .into_iter()
        .map(|warning| warning.trim().to_string())
        .filter(|warning| !warning.is_empty())
        .collect();
    result.players = result
        .players
        .into_iter()
        .map(|mut player| {
            player.name = player.name.trim().to_string();
            player.team = normalize_vision_team(&player.team);
            player.result = normalize_vision_result(&player.result);
            player.confidence = player.confidence.map(|value| value.clamp(0.0, 1.0));
            player.warnings = player
                .warnings
                .into_iter()
                .map(|warning| warning.trim().to_string())
                .filter(|warning| !warning.is_empty())
                .collect();
            player
        })
        .filter(|player| !player.name.is_empty())
        .collect();
    result
}

fn push_unique_warning(warnings: &mut Vec<String>, message: &str) {
    let trimmed = message.trim();
    if trimmed.is_empty() {
        return;
    }
    if warnings.iter().any(|item| item == trimmed) {
        return;
    }
    warnings.push(trimmed.to_string());
}

fn resolve_local_winner_candidate(
    players: &[VisionBattlePlayer],
    active_indices: &[usize],
) -> Option<(usize, &'static str)> {
    if active_indices.len() < 2 {
        return None;
    }

    let explicit_win_candidates = active_indices
        .iter()
        .copied()
        .filter(|index| players[*index].result == "win")
        .collect::<Vec<_>>();
    if explicit_win_candidates.len() == 1 {
        return Some((explicit_win_candidates[0], "模型显式标记获胜"));
    }

    let score_200_candidates = active_indices
        .iter()
        .copied()
        .filter(|index| players[*index].game_score.unwrap_or_default() >= 200)
        .collect::<Vec<_>>();
    if score_200_candidates.len() == 1 {
        return Some((score_200_candidates[0], "唯一玩家游戏分数达到 200"));
    }

    let mut ranked_scores = active_indices
        .iter()
        .copied()
        .map(|index| (index, players[index].game_score))
        .collect::<Vec<_>>();
    ranked_scores.sort_by(|left, right| {
        right
            .1
            .unwrap_or(i64::MIN)
            .cmp(&left.1.unwrap_or(i64::MIN))
            .then_with(|| left.0.cmp(&right.0))
    });
    let Some((winner_index, Some(highest_score))) = ranked_scores.first().copied() else {
        return None;
    };
    if highest_score <= 0 {
        return None;
    }
    let same_highest_count = ranked_scores
        .iter()
        .filter(|(_, score)| *score == Some(highest_score))
        .count();
    if same_highest_count != 1 {
        return None;
    }
    let others_all_zero = active_indices
        .iter()
        .copied()
        .filter(|index| *index != winner_index)
        .all(|index| players[index].game_score == Some(0));
    if others_all_zero {
        return Some((winner_index, "唯一最高游戏分且其余玩家游戏分为 0"));
    }

    None
}

fn apply_local_vision_result_rules(mut result: VisionBattleResult) -> VisionBattleResult {
    let active_indices = result
        .players
        .iter()
        .enumerate()
        .filter_map(|(index, player)| (player.result != "spectator").then_some(index))
        .collect::<Vec<_>>();
    if active_indices.is_empty() {
        return result;
    }

    let win_indices = active_indices
        .iter()
        .copied()
        .filter(|index| result.players[*index].result == "win")
        .collect::<Vec<_>>();
    let lose_indices = active_indices
        .iter()
        .copied()
        .filter(|index| result.players[*index].result == "lose")
        .collect::<Vec<_>>();

    if !win_indices.is_empty() && !lose_indices.is_empty() {
        let mut changed = false;
        for index in win_indices {
            if result.players[index].team != "red" {
                result.players[index].team = "red".into();
                changed = true;
            }
        }
        for index in lose_indices {
            if result.players[index].team != "blue" {
                result.players[index].team = "blue".into();
                changed = true;
            }
        }
        if changed {
            push_unique_warning(&mut result.warnings, "本地规则已按显式胜负补全红蓝队伍映射。");
        }
        return result;
    }

    if let Some((winner_index, reason)) =
        resolve_local_winner_candidate(&result.players, &active_indices)
    {
        let winner_name = result.players[winner_index].name.clone();
        let mut changed = false;
        for index in active_indices {
            let expected_team = if index == winner_index { "red" } else { "blue" };
            let expected_result = if index == winner_index { "win" } else { "lose" };
            if result.players[index].team != expected_team {
                result.players[index].team = expected_team.into();
                changed = true;
            }
            if result.players[index].result != expected_result {
                result.players[index].result = expected_result.into();
                changed = true;
            }
        }
        if changed {
            push_unique_warning(
                &mut result.warnings,
                &format!("本地规则已按唯一赢家候选补全胜负与队伍：{winner_name}（{reason}）。"),
            );
        }
        return result;
    }

    push_unique_warning(
        &mut result.warnings,
        "本地规则未能唯一判定胜负，已转为待修正记录。",
    );
    result
}

fn extract_json_value(text: &str) -> Result<Value, String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err("视觉模型返回内容为空。".into());
    }
    if let Ok(value) = serde_json::from_str::<Value>(trimmed) {
        return Ok(value);
    }

    let without_fence = trimmed
        .strip_prefix("```json")
        .or_else(|| trimmed.strip_prefix("```"))
        .and_then(|content| content.strip_suffix("```"))
        .map(str::trim)
        .unwrap_or(trimmed);
    if let Ok(value) = serde_json::from_str::<Value>(without_fence) {
        return Ok(value);
    }

    let start = without_fence
        .find('{')
        .ok_or_else(|| "视觉模型返回内容中未找到 JSON 起始标记。".to_string())?;
    let end = without_fence
        .rfind('}')
        .ok_or_else(|| "视觉模型返回内容中未找到 JSON 结束标记。".to_string())?;
    serde_json::from_str::<Value>(&without_fence[start..=end])
        .map_err(|error| format!("解析视觉模型 JSON 失败: {error}"))
}

const VISION_BATTLE_PROMPT: &str = r#"你是 EE2X 游戏结算截图识别器。请只返回 JSON，不要解释，不要使用 Markdown。

任务：从游戏结算截图中尽可能提取每一行玩家数据，即使部分字段看不清也不要整行丢弃。

输出以下结构：
{
  "duration": "HH:MM:SS",
  "durationSeconds": 0,
  "confidence": 0.0,
  "warnings": [],
  "players": [
    {
      "name": "玩家名",
      "team": "red|blue|unknown",
      "result": "win|lose|spectator|unknown",
      "gameScore": 0,
      "empireScore": 0,
      "economyScore": 0,
      "militaryScore": 0,
      "totalScore": 0,
      "confidence": 0.0,
      "warnings": []
    }
  ]
}

规则：
1. 队伍只用 red、blue、unknown。
2. 胜负只用 win、lose、spectator、unknown。
3. 只要能确认某一行是玩家行，就必须输出该玩家，不要因为姓名局部看不清而省略整行。
4. 姓名看不清时，优先保留可识别片段；如果仍无法确认，按出现顺序命名为 未识别玩家1、未识别玩家2……
5. 分数字段看不清时填 null，不要猜测。
6. 如果画面没有明确红蓝队标记，但能区分胜者和败者，为了后续 CSV 可用性：把所有获胜玩家标为 red，把所有落败玩家标为 blue。
7. 如果只有一名玩家的游戏分数明显是 200 或唯一高亮，通常将其视为胜者；其余正常玩家视为落败，除非画面明确表示观战。
8. 只有在明确不是参战玩家时才标 spectator。
9. 玩家名、队伍、胜负或分数不确定时，将问题写入 warnings，并降低 confidence。
10. 只有在完全无法确认这是游戏结算页时，players 才返回空数组，confidence 小于 0.4。"#;

fn build_capture_feedback_target(
    monitor: &xcap::Monitor,
    width: u32,
    height: u32,
) -> Result<CaptureFeedbackTarget, String> {
    Ok(CaptureFeedbackTarget {
        x: monitor
            .x()
            .map_err(|error| format!("读取显示器 X 坐标失败: {error}"))?,
        y: monitor
            .y()
            .map_err(|error| format!("读取显示器 Y 坐标失败: {error}"))?,
        width,
        height,
    })
}

fn encode_data_url_component(input: &str) -> String {
    fn hex(byte: u8) -> char {
        match byte {
            0..=9 => (b'0' + byte) as char,
            _ => (b'A' + (byte - 10)) as char,
        }
    }

    let mut encoded = String::with_capacity(input.len() * 3);
    for &byte in input.as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                encoded.push(byte as char)
            }
            _ => {
                encoded.push('%');
                encoded.push(hex(byte >> 4));
                encoded.push(hex(byte & 0x0F));
            }
        }
    }
    encoded
}

fn build_capture_feedback_html() -> String {
    format!(
        r#"<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta
      name="viewport"
      content="width=device-width,height=device-height,initial-scale=1,maximum-scale=1,user-scalable=no"
    />
    <style>
      html,
      body {{
        width: 100%;
        height: 100%;
        margin: 0;
        overflow: hidden;
        background: transparent;
        cursor: none;
      }}

      body {{
        pointer-events: none;
      }}

      .flash {{
        position: fixed;
        inset: 0;
        background: rgba(255, 255, 255, 0.98);
        opacity: 0;
      }}

      .flash.active {{
        animation: flash-fade {flash_ms}ms ease-out forwards;
      }}

      @keyframes flash-fade {{
        from {{
          opacity: 1;
        }}
        to {{
          opacity: 0;
        }}
      }}
    </style>
  </head>
  <body>
    <div class="flash" id="flash"></div>
    <audio id="shutter" preload="auto" src="{audio_src}"></audio>
    <script>
      (() => {{
        const flash = document.getElementById("flash");
        const sound = document.getElementById("shutter");

        window.__captureFeedbackReplay = () => {{
          if (flash) {{
            flash.classList.remove("active");
            void flash.offsetWidth;
            flash.classList.add("active");
          }}

          if (sound) {{
            sound.pause();
            sound.volume = 0.9;
            sound.currentTime = 0;
            const playPromise = sound.play();
            if (playPromise && typeof playPromise.catch === "function") {{
              playPromise.catch(() => {{}});
            }}
          }}
        }};
      }})();
    </script>
  </body>
</html>"#,
        flash_ms = CAPTURE_FEEDBACK_FLASH_MS,
        audio_src = CAPTURE_FEEDBACK_AUDIO_DATA_URI
    )
}

fn capture_feedback_page_url() -> Result<Url, String> {
    let html = build_capture_feedback_html();
    let url = format!(
        "data:text/html;charset=utf-8,{}",
        encode_data_url_component(&html)
    );
    Url::parse(&url).map_err(|error| format!("构造截图反馈页面失败: {error}"))
}

fn next_capture_feedback_sequence(state: &CaptureFeedbackState) -> u64 {
    let mut sequence = state
        .sequence
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    *sequence += 1;
    *sequence
}

fn current_capture_feedback_sequence(state: &CaptureFeedbackState) -> u64 {
    *state
        .sequence
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn build_capture_feedback_window<R: Runtime>(
    app: &AppHandle<R>,
) -> Result<WebviewWindow<R>, String> {
    let page_url = capture_feedback_page_url()?;
    WebviewWindowBuilder::new(
        app,
        CAPTURE_FEEDBACK_WINDOW_LABEL,
        WebviewUrl::External(page_url),
    )
    .visible(false)
    .transparent(true)
    .decorations(false)
    .resizable(false)
    .focused(false)
    .focusable(false)
    .always_on_top(true)
    .visible_on_all_workspaces(true)
    .skip_taskbar(true)
    .shadow(false)
    .on_page_load(|window, payload| {
        if payload.event() == PageLoadEvent::Finished {
            let _ = window.hide();
        }
    })
    .build()
    .map_err(|error| format!("创建截图反馈窗失败: {error}"))
}

fn ensure_capture_feedback_window<R: Runtime>(
    app: &AppHandle<R>,
) -> Result<WebviewWindow<R>, String> {
    if let Some(window) = app.get_webview_window(CAPTURE_FEEDBACK_WINDOW_LABEL) {
        return Ok(window);
    }

    build_capture_feedback_window(app)
}

fn prewarm_capture_feedback_window<R: Runtime>(app: &AppHandle<R>) {
    if let Err(error) = ensure_capture_feedback_window(app) {
        eprintln!("[capture-feedback] 预热反馈窗失败: {error}");
    }
}

fn replay_capture_feedback_window<R: Runtime>(window: &WebviewWindow<R>) -> Result<(), String> {
    match window.eval(CAPTURE_FEEDBACK_REPLAY_SCRIPT) {
        Ok(()) => Ok(()),
        Err(initial_error) => {
            std::thread::sleep(Duration::from_millis(60));
            window
                .eval(CAPTURE_FEEDBACK_REPLAY_SCRIPT)
                .map_err(|retry_error| {
                    format!("触发截图反馈动画失败: {initial_error}; 重试后仍失败: {retry_error}")
                })
        }
    }
}

fn spawn_capture_feedback_window<R: Runtime>(
    app: &AppHandle<R>,
    feedback_state: &CaptureFeedbackState,
    target: CaptureFeedbackTarget,
) -> Result<(), String> {
    let window = ensure_capture_feedback_window(app)?;
    let _ = window.hide();

    window
        .set_position(Position::Physical(PhysicalPosition::new(
            target.x, target.y,
        )))
        .map_err(|error| format!("设置反馈窗位置失败: {error}"))?;
    window
        .set_size(Size::Physical(PhysicalSize::new(
            target.width,
            target.height,
        )))
        .map_err(|error| format!("设置反馈窗尺寸失败: {error}"))?;
    window
        .set_ignore_cursor_events(true)
        .map_err(|error| format!("设置反馈窗穿透失败: {error}"))?;
    window
        .set_focusable(false)
        .map_err(|error| format!("设置反馈窗不可聚焦失败: {error}"))?;
    window
        .set_always_on_top(true)
        .map_err(|error| format!("设置反馈窗置顶失败: {error}"))?;
    window
        .set_skip_taskbar(true)
        .map_err(|error| format!("设置反馈窗跳过任务栏失败: {error}"))?;
    window
        .show()
        .map_err(|error| format!("显示反馈窗失败: {error}"))?;
    replay_capture_feedback_window(&window)?;

    let sequence = next_capture_feedback_sequence(feedback_state);
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(CAPTURE_FEEDBACK_CLOSE_DELAY_MS)).await;
        let current_sequence = {
            let state = app_handle.state::<CaptureFeedbackState>();
            current_capture_feedback_sequence(state.inner())
        };
        if current_sequence != sequence {
            return;
        }
        if let Some(window) = app_handle.get_webview_window(CAPTURE_FEEDBACK_WINDOW_LABEL) {
            let _ = window.hide();
        }
    });

    Ok(())
}

fn parse_png_dimensions(bytes: &[u8]) -> Result<(u32, u32), String> {
    const PNG_SIGNATURE: &[u8; 8] = b"\x89PNG\r\n\x1a\n";
    if bytes.len() < 24 {
        return Err("PNG 文件内容不完整，无法读取截图尺寸。".into());
    }
    if &bytes[..8] != PNG_SIGNATURE {
        return Err("结算截图不是有效的 PNG 文件。".into());
    }
    let width = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let height = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    if width == 0 || height == 0 {
        return Err("PNG 截图尺寸无效。".into());
    }
    Ok((width, height))
}

#[tauri::command]
pub(super) async fn capture_vision_screenshot(
    app: AppHandle,
    feedback_state: State<'_, CaptureFeedbackState>,
    payload: Option<VisionCaptureOptions>,
) -> Result<VisionCaptureResult, String> {
    let options = payload.unwrap_or_default();
    let mut monitors = xcap::Monitor::all().map_err(|error| format!("获取显示器失败: {error}"))?;
    if monitors.is_empty() {
        return Err("未检测到可截图的显示器。".into());
    }

    let monitor_index = monitors
        .iter()
        .position(|monitor| monitor.is_primary().unwrap_or(false))
        .unwrap_or(0);
    let monitor = monitors.remove(monitor_index);
    let monitor_name = monitor.friendly_name().ok();
    let image = monitor
        .capture_image()
        .map_err(|error| format!("捕获屏幕截图失败: {error}"))?;
    let width = image.width();
    let height = image.height();
    let feedback_target = if options.show_feedback {
        match build_capture_feedback_target(&monitor, width, height) {
            Ok(target) => Some(target),
            Err(error) => {
                eprintln!("[capture-feedback] 读取显示器位置失败: {error}");
                None
            }
        }
    } else {
        None
    };
    let captured_at = Utc::now().to_rfc3339();
    let (data_root, screenshot_dir) = dated_settlement_data_dir(&app, SETTLEMENT_SCREENSHOT_DIR)
        .map_err(|error| format!("创建结算截图目录失败: {error}"))?;
    let screenshot_file = format!("ee2x-settlement-vision-{}.png", settlement_file_timestamp());
    let screenshot_path = screenshot_dir.join(&screenshot_file);

    image
        .save(&screenshot_path)
        .map_err(|error| format!("编码 PNG 截图失败: {error}"))?;
    let bytes =
        fs::read(&screenshot_path).map_err(|error| format!("读取 PNG 截图失败: {error}"))?;

    let result = VisionCaptureResult {
        width,
        height,
        png_base64: BASE64_STANDARD.encode(bytes),
        captured_at,
        monitor_name,
        screenshot_path: screenshot_path.to_string_lossy().to_string(),
        screenshot_file,
        data_root: data_root.to_string_lossy().to_string(),
    };

    if options.show_feedback {
        if let Some(target) = feedback_target {
            if let Err(error) = spawn_capture_feedback_window(&app, feedback_state.inner(), target)
            {
                eprintln!("[capture-feedback] 反馈窗触发失败: {error}");
            }
        }
    }

    Ok(result)
}

#[tauri::command]
pub(super) fn load_settlement_screenshot_capture(
    app: AppHandle,
    path: String,
) -> Result<VisionCaptureResult, String> {
    let normalized = normalize_path(&path);
    if normalized.trim().is_empty() {
        return Err("未提供结算截图路径。".into());
    }

    let screenshot_root = settlement_data_root(&app)
        .map_err(|error| format!("读取结算数据目录失败: {error}"))?
        .join(SETTLEMENT_SCREENSHOT_DIR);
    let screenshot_root_key = normalized_path_key_from_path(&screenshot_root);
    let screenshot_path = canonicalize_or_original(Path::new(&normalized));
    let screenshot_key = normalized_path_key_from_path(&screenshot_path);
    if !path_key_is_within_root(&screenshot_key, &screenshot_root_key) {
        return Err("只能加载结算截图目录中的 PNG 文件。".into());
    }
    if !screenshot_path.is_file() {
        return Err("指定的结算截图不存在。".into());
    }
    if !is_png_file(&screenshot_path) {
        return Err("只支持加载 PNG 结算截图。".into());
    }

    let bytes = fs::read(&screenshot_path).map_err(|error| format!("读取结算截图失败: {error}"))?;
    let (width, height) = parse_png_dimensions(&bytes)?;
    let data_root =
        settlement_data_root(&app).map_err(|error| format!("读取结算数据目录失败: {error}"))?;
    Ok(VisionCaptureResult {
        width,
        height,
        png_base64: BASE64_STANDARD.encode(bytes),
        captured_at: settlement_file_created_at_string(&screenshot_path),
        monitor_name: None,
        screenshot_path: normalize_path(&screenshot_path.to_string_lossy()),
        screenshot_file: screenshot_path
            .file_name()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_default(),
        data_root: data_root.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub(super) async fn recognize_vision_battle(
    payload: VisionRecognizePayload,
) -> Result<VisionBattleResult, String> {
    let api_base = normalize_http_endpoint(&payload.api_url, "视觉模型地址")?;
    let api_key = payload.api_key.trim();
    if api_key.is_empty() {
        return Err("请先填写视觉模型 Key。".into());
    }
    let model = payload.model.trim();
    if model.is_empty() {
        return Err("请先填写视觉模型名称。".into());
    }
    if payload.png_base64.trim().is_empty() {
        return Err("截图内容为空，请重新截图。".into());
    }

    let request_body = json!({
        "model": model,
        "temperature": 0,
        "max_tokens": 2048,
        "messages": [
            {
                "role": "user",
                "content": [
                    {
                        "type": "text",
                        "text": format!(
                            "{}\n\n截图原始分辨率：{}x{}。",
                            VISION_BATTLE_PROMPT,
                            payload.width,
                            payload.height
                        )
                    },
                    {
                        "type": "image_url",
                        "image_url": {
                            "url": format!("data:image/png;base64,{}", payload.png_base64)
                        }
                    }
                ]
            }
        ]
    });

    let response = http_client()
        .post(format!("{api_base}/v1/chat/completions"))
        .bearer_auth(api_key)
        .json(&request_body)
        .send()
        .await
        .map_err(|error| format!("视觉模型请求失败: {error}"))?;
    let status = response.status();
    let body = response
        .text()
        .await
        .map_err(|error| format!("读取视觉模型响应失败: {error}"))?;
    if !status.is_success() {
        return Err(format!(
            "视觉模型请求失败: HTTP {} {}",
            status.as_u16(),
            truncate_http_body(&body)
        ));
    }

    let response_json: Value =
        serde_json::from_str(&body).map_err(|error| format!("解析视觉模型响应失败: {error}"))?;
    let content = response_json
        .get("choices")
        .and_then(Value::as_array)
        .and_then(|choices| choices.first())
        .and_then(|choice| choice.get("message"))
        .and_then(|message| message.get("content"))
        .ok_or_else(|| "视觉模型响应缺少 choices[0].message.content。".to_string())?;
    let content_text = content
        .as_str()
        .map(str::to_string)
        .unwrap_or_else(|| content.to_string());
    let value = extract_json_value(&content_text)?;
    let mut result: VisionBattleResult = serde_json::from_value(value)
        .map_err(|error| format!("视觉模型 JSON 字段不符合预期: {error}"))?;
    result.raw_text = Some(content_text);
    let result = apply_local_vision_result_rules(normalize_vision_result_payload(result));
    if result.players.is_empty() {
        return Err("视觉模型未识别到玩家，请确认截图为游戏结算页。".into());
    }
    Ok(result)
}

#[tauri::command]
pub(super) fn archive_vision_battle_csv(
    app: AppHandle,
    payload: VisionArchiveCsvPayload,
) -> Result<VisionArchiveCsvResult, String> {
    if payload.csv.trim().is_empty() {
        return Err("CSV 内容为空，无法归档。".into());
    }

    let (data_root, csv_dir) = dated_settlement_data_dir(&app, SETTLEMENT_CSV_DIR)
        .map_err(|error| format!("创建结算 CSV 目录失败: {error}"))?;
    let fallback_stem = format!("ee2x-launcher-vision-{}", settlement_file_timestamp());
    let csv_file = sanitize_data_file_name(&payload.csv_file, &fallback_stem, "csv");
    let csv_path = csv_dir.join(&csv_file);
    fs::write(&csv_path, payload.csv.as_bytes())
        .map_err(|error| format!("保存结算 CSV 失败: {error}"))?;

    Ok(VisionArchiveCsvResult {
        csv_path: csv_path.to_string_lossy().to_string(),
        csv_file,
        saved_at: Utc::now().to_rfc3339(),
        data_root: data_root.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub(super) fn list_unparsed_settlement_screenshots(
    app: AppHandle,
) -> Result<Vec<UnparsedSettlementScreenshotSummary>, String> {
    scan_unparsed_settlement_screenshots(&app).map_err(|error| error.to_string())
}

#[tauri::command]
pub(super) fn list_settlement_vision_records(
    app: AppHandle,
) -> Result<Vec<SettlementVisionRecordSummary>, String> {
    scan_settlement_vision_records(&app)
        .map(|items| {
            items
                .into_iter()
                .map(|item| SettlementVisionRecordSummary {
                    id: item.detail.id,
                    created_at: item.detail.created_at,
                    updated_at: item.detail.updated_at,
                    legacy_imported: item.detail.legacy_imported,
                    screenshot_path: item.detail.screenshot_path,
                    screenshot_file: item.detail.screenshot_file,
                    csv_path: item.detail.csv_path,
                    csv_file: item.detail.csv_file,
                    status: item.detail.status,
                    recognition_summary: item.detail.recognition_summary,
                    last_submit: item.detail.last_submit,
                })
                .collect::<Vec<_>>()
        })
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub(super) fn get_settlement_vision_record(
    app: AppHandle,
    id: String,
) -> Result<SettlementVisionRecordDetail, String> {
    find_settlement_vision_record(&app, &id)
        .map_err(|error| error.to_string())?
        .map(|record| record.detail)
        .ok_or_else(|| "未找到指定的结算记录。".into())
}

#[tauri::command]
pub(super) fn save_settlement_vision_record(
    app: AppHandle,
    payload: SettlementVisionRecordSavePayload,
) -> Result<SettlementVisionRecordDetail, String> {
    let csv = payload.csv.replace("\r\n", "\n");
    if csv.trim().is_empty() {
        return Err("CSV 内容为空，无法保存结算记录。".into());
    }

    let existing = if payload.id.trim().is_empty() {
        None
    } else {
        find_settlement_vision_record(&app, &payload.id).map_err(|error| error.to_string())?
    };

    let record_id = sanitize_settlement_record_id(&payload.id);
    let created_at = if !payload.created_at.trim().is_empty() {
        payload.created_at.trim().to_string()
    } else if let Some(record) = existing.as_ref() {
        record.detail.created_at.clone()
    } else {
        Utc::now().to_rfc3339()
    };
    let updated_at = Utc::now().to_rfc3339();

    let fallback_csv_stem = format!("ee2x-launcher-vision-{}", settlement_file_timestamp());
    let desired_csv_file = if !payload.csv_file.trim().is_empty() {
        payload.csv_file.trim().to_string()
    } else if let Some(record) = existing.as_ref() {
        record.detail.csv_file.clone()
    } else {
        Path::new(payload.csv_path.trim())
            .file_name()
            .map(|value| value.to_string_lossy().to_string())
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| fallback_csv_stem.clone())
    };
    let csv_file = sanitize_data_file_name(&desired_csv_file, &fallback_csv_stem, "csv");
    let csv_dir = settlement_path_for_date(&app, SETTLEMENT_CSV_DIR, &created_at)
        .map_err(|error| error.to_string())?;
    let csv_path = csv_dir.join(&csv_file);
    fs::write(&csv_path, csv.as_bytes()).map_err(|error| format!("保存结算 CSV 失败: {error}"))?;

    if let Some(old_csv_path) = existing
        .as_ref()
        .and_then(|record| record.csv_fs_path.as_ref())
        .filter(|path| {
            normalized_path_key_from_path(path) != normalized_path_key_from_path(&csv_path)
        })
    {
        let _ = fs::remove_file(old_csv_path);
    }

    let screenshot_path = if !payload.screenshot_path.trim().is_empty() {
        normalize_path(&payload.screenshot_path)
    } else {
        existing
            .as_ref()
            .map(|record| record.detail.screenshot_path.clone())
            .unwrap_or_default()
    };
    let screenshot_file = if !payload.screenshot_file.trim().is_empty() {
        Path::new(payload.screenshot_file.trim())
            .file_name()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_else(|| payload.screenshot_file.trim().to_string())
    } else if !screenshot_path.trim().is_empty() {
        Path::new(&screenshot_path)
            .file_name()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_default()
    } else {
        existing
            .as_ref()
            .map(|record| record.detail.screenshot_file.clone())
            .unwrap_or_default()
    };

    let legacy_imported = payload.legacy_imported
        || existing
            .as_ref()
            .map(|record| record.detail.legacy_imported)
            .unwrap_or(false);
    let default_csv = if !payload.default_csv.trim().is_empty() {
        payload.default_csv.replace("\r\n", "\n")
    } else {
        existing
            .as_ref()
            .map(|record| record.detail.default_csv.clone())
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| csv.clone())
    };
    let recognition_summary = normalize_settlement_recognition_summary(
        &payload.recognition_summary,
        &csv,
        legacy_imported,
    );
    let last_submit = payload.last_submit.clone().map(|mut value| {
        value.message = value.message.trim().to_string();
        if value.submitted_at.trim().is_empty() {
            value.submitted_at = updated_at.clone();
        } else {
            value.submitted_at = value.submitted_at.trim().to_string();
        }
        value.match_id = value.match_id.filter(|match_id| *match_id > 0);
        value
    });
    let status = normalize_settlement_record_status(
        &payload.status,
        last_submit
            .as_ref()
            .or_else(|| existing.as_ref().and_then(|record| record.detail.last_submit.as_ref())),
    );

    let manifest = SettlementVisionRecordManifest {
        id: record_id.clone(),
        created_at: created_at.clone(),
        updated_at: updated_at.clone(),
        legacy_imported,
        screenshot_path: screenshot_path.clone(),
        screenshot_file,
        csv_path: normalize_path(&csv_path.to_string_lossy()),
        csv_file,
        default_csv,
        status,
        recognition_summary,
        last_submit,
    };

    let manifest_path = settlement_manifest_path(&app, &created_at, &record_id)
        .map_err(|error| error.to_string())?;
    write_json(&manifest_path, &manifest).map_err(|error| format!("保存结算记录失败: {error}"))?;

    if let Some(old_manifest_path) = existing
        .as_ref()
        .and_then(|record| record.manifest_path.as_ref())
        .filter(|path| {
            normalized_path_key_from_path(path) != normalized_path_key_from_path(&manifest_path)
        })
    {
        let _ = fs::remove_file(old_manifest_path);
    }

    Ok(manifest.to_detail(csv))
}

#[tauri::command]
pub(super) fn delete_settlement_vision_record(app: AppHandle, id: String) -> Result<bool, String> {
    let Some(record) =
        find_settlement_vision_record(&app, &id).map_err(|error| error.to_string())?
    else {
        return Ok(false);
    };

    if let Some(manifest_path) = record.manifest_path.as_ref() {
        let _ = fs::remove_file(manifest_path);
    }
    if let Some(csv_path) = record.csv_fs_path.as_ref() {
        let _ = fs::remove_file(csv_path);
    }
    if let Some(screenshot_path) = record.screenshot_fs_path.as_ref() {
        let _ = fs::remove_file(screenshot_path);
    }
    Ok(true)
}

async fn parse_submit_response(response: reqwest::Response, label: &str) -> Result<Value, String> {
    let status = response.status();
    let body = response
        .text()
        .await
        .map_err(|error| format!("读取{label}响应失败: {error}"))?;
    if !status.is_success() {
        return Err(format!(
            "{label}失败: HTTP {} {}",
            status.as_u16(),
            truncate_http_body(&body)
        ));
    }
    match serde_json::from_str::<Value>(&body) {
        Ok(value) => Ok(value),
        Err(_) => Ok(json!({
            "success": true,
            "message": body,
        })),
    }
}

async fn submit_vision_battle_json(
    url: &str,
    auth_token: &str,
    payload: &VisionBattleSubmitPayload,
    replace_existing: bool,
) -> Result<Value, String> {
    let request_body = json!({
        "csv": payload.csv,
        "csvContent": payload.csv,
        "csv_file": payload.csv_file,
        "csvFile": payload.csv_file,
    });
    let request = if replace_existing {
        http_client().put(url)
    } else {
        http_client().post(url)
    };
    let label = if replace_existing {
        "覆盖原战报"
    } else {
        "提交截图识别战报"
    };
    let response = request
        .bearer_auth(auth_token.trim())
        .json(&request_body)
        .send()
        .await
        .map_err(|error| format!("{label}失败: {error}"))?;
    parse_submit_response(response, label).await
}

async fn submit_vision_battle_multipart(
    url: &str,
    auth_token: &str,
    payload: &VisionBattleSubmitPayload,
    replace_existing: bool,
) -> Result<Value, String> {
    let csv_file = if payload.csv_file.trim().is_empty() {
        "ee2x-launcher-vision.csv".to_string()
    } else {
        payload.csv_file.trim().to_string()
    };
    let file_part = Part::bytes(payload.csv.clone().into_bytes())
        .file_name(csv_file.clone())
        .mime_str("text/csv")
        .map_err(|error| format!("构建 CSV 表单失败: {error}"))?;
    let form = Form::new()
        .text("csv", payload.csv.clone())
        .text("csv_file", csv_file.clone())
        .text("csvFile", csv_file)
        .part("file", file_part);
    let request = if replace_existing {
        http_client().put(url)
    } else {
        http_client().post(url)
    };
    let label = if replace_existing {
        "覆盖原战报"
    } else {
        "提交截图识别战报"
    };
    let response = request
        .bearer_auth(auth_token.trim())
        .multipart(form)
        .send()
        .await
        .map_err(|error| format!("{label}失败: {error}"))?;
    parse_submit_response(response, label).await
}

#[tauri::command]
pub(super) async fn submit_vision_battle_csv(
    app: AppHandle,
    payload: VisionBattleSubmitPayload,
) -> Result<Value, String> {
    let server_base = normalize_http_endpoint(&payload.server_url, "游戏结算服务地址")?;
    if payload.csv.trim().is_empty() {
        return Err("CSV 内容为空，无法提交。".into());
    }
    let session = load_user(&app)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "请先登录账号。".to_string())?;
    let auth_token = session.token.trim().to_string();
    if auth_token.is_empty() {
        return Err("请先登录账号。".into());
    }

    let (url, replace_existing) = if let Some(target_match_id) = payload.target_match_id {
        if target_match_id <= 0 {
            return Err("目标战报 ID 无效，无法覆盖。".into());
        }
        (
            format!("{server_base}/api/admin/history/match/{target_match_id}"),
            true,
        )
    } else {
        (format!("{server_base}/api/battle/submit"), false)
    };
    match submit_vision_battle_json(&url, &auth_token, &payload, replace_existing).await {
        Ok(value) => Ok(value),
        Err(first_error) => match submit_vision_battle_multipart(
            &url,
            &auth_token,
            &payload,
            replace_existing,
        )
        .await {
            Ok(value) => Ok(value),
            Err(second_error) => Err(format!(
                "{first_error}；multipart 兜底也失败: {second_error}"
            )),
        },
    }
}

fn key_code_to_global_code(key_code: i32) -> Option<Code> {
    match key_code {
        8 => Some(Code::Backspace),
        9 => Some(Code::Tab),
        13 => Some(Code::Enter),
        27 => Some(Code::Escape),
        32 => Some(Code::Space),
        33 => Some(Code::PageUp),
        34 => Some(Code::PageDown),
        35 => Some(Code::End),
        36 => Some(Code::Home),
        37 => Some(Code::ArrowLeft),
        38 => Some(Code::ArrowUp),
        39 => Some(Code::ArrowRight),
        40 => Some(Code::ArrowDown),
        44 => Some(Code::PrintScreen),
        45 => Some(Code::Insert),
        46 => Some(Code::Delete),
        48 => Some(Code::Digit0),
        49 => Some(Code::Digit1),
        50 => Some(Code::Digit2),
        51 => Some(Code::Digit3),
        52 => Some(Code::Digit4),
        53 => Some(Code::Digit5),
        54 => Some(Code::Digit6),
        55 => Some(Code::Digit7),
        56 => Some(Code::Digit8),
        57 => Some(Code::Digit9),
        65 => Some(Code::KeyA),
        66 => Some(Code::KeyB),
        67 => Some(Code::KeyC),
        68 => Some(Code::KeyD),
        69 => Some(Code::KeyE),
        70 => Some(Code::KeyF),
        71 => Some(Code::KeyG),
        72 => Some(Code::KeyH),
        73 => Some(Code::KeyI),
        74 => Some(Code::KeyJ),
        75 => Some(Code::KeyK),
        76 => Some(Code::KeyL),
        77 => Some(Code::KeyM),
        78 => Some(Code::KeyN),
        79 => Some(Code::KeyO),
        80 => Some(Code::KeyP),
        81 => Some(Code::KeyQ),
        82 => Some(Code::KeyR),
        83 => Some(Code::KeyS),
        84 => Some(Code::KeyT),
        85 => Some(Code::KeyU),
        86 => Some(Code::KeyV),
        87 => Some(Code::KeyW),
        88 => Some(Code::KeyX),
        89 => Some(Code::KeyY),
        90 => Some(Code::KeyZ),
        112 => Some(Code::F1),
        113 => Some(Code::F2),
        114 => Some(Code::F3),
        115 => Some(Code::F4),
        116 => Some(Code::F5),
        117 => Some(Code::F6),
        118 => Some(Code::F7),
        119 => Some(Code::F8),
        120 => Some(Code::F9),
        121 => Some(Code::F10),
        122 => Some(Code::F11),
        123 => Some(Code::F12),
        _ => None,
    }
}

fn shortcut_from_key_codes(keys: &[i32]) -> Result<Shortcut, String> {
    let mut modifiers = Modifiers::empty();
    let mut code = None;
    for key in keys {
        match *key {
            16 => modifiers |= Modifiers::SHIFT,
            17 => modifiers |= Modifiers::CONTROL,
            18 => modifiers |= Modifiers::ALT,
            91 | 93 => modifiers |= Modifiers::META,
            value => {
                code = key_code_to_global_code(value);
            }
        }
    }

    let code = code.ok_or_else(|| "快捷键需要包含一个非修饰键。".to_string())?;
    Ok(Shortcut::new(
        if modifiers.is_empty() {
            None
        } else {
            Some(modifiers)
        },
        code,
    ))
}

fn update_vision_shortcut<R: Runtime>(
    app: &AppHandle<R>,
    state: &VisionShortcutState,
    enabled: bool,
    hotkey_keys: &[i32],
) -> Result<bool, String> {
    let previous = state
        .current
        .lock()
        .map_err(|_| "截图识别快捷键状态锁定失败。".to_string())?
        .take();
    if let Some(shortcut) = previous {
        let _ = app.global_shortcut().unregister(shortcut);
    }

    if !enabled {
        return Ok(false);
    }

    let shortcut = shortcut_from_key_codes(hotkey_keys)?;
    let shortcut_for_state = shortcut.clone();
    app.global_shortcut()
        .on_shortcut(shortcut, move |app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                let _ = app.emit(
                    SETTLEMENT_VISION_HOTKEY_EVENT,
                    json!({
                        "triggeredAt": Utc::now().to_rfc3339()
                    }),
                );
            }
        })
        .map_err(|error| format!("注册截图识别快捷键失败: {error}"))?;
    *state
        .current
        .lock()
        .map_err(|_| "截图识别快捷键状态锁定失败。".to_string())? = Some(shortcut_for_state);
    Ok(true)
}

#[tauri::command]
pub(super) fn register_vision_settlement_shortcut(
    app: AppHandle,
    state: State<'_, VisionShortcutState>,
    enabled: bool,
    hotkey_keys: Vec<i32>,
) -> Result<bool, String> {
    update_vision_shortcut(&app, &state, enabled, &hotkey_keys)
}


pub(super) fn initialize(app: &AppHandle) -> Result<()> {
    app.plugin(tauri_plugin_global_shortcut::Builder::new().build())?;
    ensure_settlement_data_dirs(app)?;
    prewarm_capture_feedback_window(app);
    let config = load_config(app)?;
    if config.settlement_vision_enabled {
        update_vision_shortcut(
            app,
            &app.state::<VisionShortcutState>(),
            true,
            &config.settlement_vision_hotkey_keys,
        ).map_err(|error| anyhow!(error))?;
    }
    Ok(())
}

const CAPTURE_FEEDBACK_CLOSE_DELAY_MS: u64 = 260;

const CAPTURE_FEEDBACK_REPLAY_SCRIPT: &str =
    "window.__captureFeedbackReplay && window.__captureFeedbackReplay();";

const CAPTURE_FEEDBACK_AUDIO_DATA_URI: &str = "data:audio/wav;base64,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";

impl SettlementVisionRecordManifest {
    fn to_detail(&self, csv: String) -> SettlementVisionRecordDetail {
        SettlementVisionRecordDetail {
            id: self.id.clone(),
            created_at: self.created_at.clone(),
            updated_at: self.updated_at.clone(),
            legacy_imported: self.legacy_imported,
            screenshot_path: self.screenshot_path.clone(),
            screenshot_file: self.screenshot_file.clone(),
            csv_path: self.csv_path.clone(),
            csv_file: self.csv_file.clone(),
            default_csv: self.default_csv.clone(),
            csv,
            status: self.status.clone(),
            recognition_summary: self.recognition_summary.clone(),
            last_submit: self.last_submit.clone(),
        }
    }
}


fn path_key_is_within_root(path_key: &str, root_key: &str) -> bool {
    path_key == root_key || path_key.starts_with(&format!("{root_key}\\"))
}


fn deserialize_i64ish<'de, D>(deserializer: D) -> std::result::Result<i64, D::Error>
where
    D: Deserializer<'de>,
{
    let value = Value::deserialize(deserializer)?;
    Ok(match value {
        Value::Number(number) => number.as_i64().unwrap_or_else(|| {
            number
                .as_f64()
                .map(|value| value.round() as i64)
                .unwrap_or(0)
        }),
        Value::String(text) => text.trim().parse::<i64>().unwrap_or(0),
        Value::Bool(flag) => i64::from(flag),
        _ => 0,
    })
}


fn deserialize_stringish<'de, D>(deserializer: D) -> std::result::Result<String, D::Error>
where
    D: Deserializer<'de>,
{
    let value = Value::deserialize(deserializer)?;
    Ok(match value {
        Value::Null => String::new(),
        Value::String(text) => text,
        Value::Number(number) => number.to_string(),
        Value::Bool(flag) => flag.to_string(),
        _ => String::new(),
    })
}


fn deserialize_string_listish<'de, D>(
    deserializer: D,
) -> std::result::Result<Vec<String>, D::Error>
where
    D: Deserializer<'de>,
{
    let value = Value::deserialize(deserializer)?;
    let items = match value {
        Value::Null => Vec::new(),
        Value::Array(values) => values
            .into_iter()
            .filter_map(|item| match item {
                Value::Null => None,
                Value::String(text) => {
                    let trimmed = text.trim().to_string();
                    (!trimmed.is_empty()).then_some(trimmed)
                }
                Value::Number(number) => Some(number.to_string()),
                Value::Bool(flag) => Some(flag.to_string()),
                _ => None,
            })
            .collect::<Vec<_>>(),
        Value::String(text) => text
            .split(',')
            .map(str::trim)
            .filter(|item| !item.is_empty())
            .map(str::to_string)
            .collect::<Vec<_>>(),
        _ => Vec::new(),
    };
    Ok(items)
}


fn deserialize_option_i64ish<'de, D>(deserializer: D) -> std::result::Result<Option<i64>, D::Error>
where
    D: Deserializer<'de>,
{
    let value = Value::deserialize(deserializer)?;
    Ok(match value {
        Value::Null => None,
        Value::Number(number) => number
            .as_i64()
            .or_else(|| number.as_f64().map(|value| value.round() as i64)),
        Value::String(text) => {
            let trimmed = text.trim();
            if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("null") {
                None
            } else {
                trimmed
                    .parse::<f64>()
                    .ok()
                    .map(|value| value.round() as i64)
            }
        }
        Value::Bool(flag) => Some(i64::from(flag)),
        _ => None,
    })
}


fn deserialize_f64ish<'de, D>(deserializer: D) -> std::result::Result<f64, D::Error>
where
    D: Deserializer<'de>,
{
    let value = Value::deserialize(deserializer)?;
    Ok(match value {
        Value::Number(number) => number.as_f64().unwrap_or(0.0),
        Value::String(text) => text.trim().parse::<f64>().unwrap_or(0.0),
        Value::Bool(flag) => f64::from(flag),
        _ => 0.0,
    })
}


fn deserialize_option_f64ish<'de, D>(deserializer: D) -> std::result::Result<Option<f64>, D::Error>
where
    D: Deserializer<'de>,
{
    let value = Value::deserialize(deserializer)?;
    Ok(match value {
        Value::Null => None,
        Value::Number(number) => number.as_f64(),
        Value::String(text) => {
            let trimmed = text.trim();
            if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("null") {
                None
            } else {
                trimmed.parse::<f64>().ok()
            }
        }
        Value::Bool(flag) => Some(f64::from(flag)),
        _ => None,
    })
}

