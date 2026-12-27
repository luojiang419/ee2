from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

from ee2x_update_suite.shared.constants import (
    DEFAULT_CHANNEL,
    DEFAULT_MOD_BACKEND_ID,
    DEFAULT_MOD_BACKEND_NAME,
    DEFAULT_MOD_BACKEND_URL,
    DEFAULT_YUANHANG_BACKEND_ID,
    DEFAULT_YUANHANG_BACKEND_NAME,
    DEFAULT_YUANHANG_BACKEND_URL,
)
from ee2x_update_suite.shared.json_utils import load_json, save_json


@dataclass(slots=True)
class PublishBackendEntry:
    id: str
    name: str
    backendBaseUrl: str
    adminUsername: str
    adminPassword: str
    channel: str = DEFAULT_CHANNEL
    publishToken: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "backendBaseUrl": self.backendBaseUrl,
            "adminUsername": self.adminUsername,
            "adminPassword": self.adminPassword,
            "channel": self.channel,
            **({"publishToken": self.publishToken} if self.publishToken else {}),
        }


@dataclass(slots=True)
class PublishBackendState:
    backends: list[PublishBackendEntry]
    selectedBackendId: str

    @property
    def current(self) -> PublishBackendEntry:
        for backend in self.backends:
            if backend.id == self.selectedBackendId:
                return backend
        return self.backends[0]

    def to_dict(self) -> dict[str, Any]:
        return {
            "selectedBackendId": self.selectedBackendId,
            "backends": [backend.to_dict() for backend in self.backends],
        }


def _normalize_url(value: Any, fallback: str = "") -> str:
    return str(value or fallback).strip().rstrip("/")


def _default_backend_entries() -> list[PublishBackendEntry]:
    return [
        PublishBackendEntry(
            id=DEFAULT_MOD_BACKEND_ID,
            name=DEFAULT_MOD_BACKEND_NAME,
            backendBaseUrl=DEFAULT_MOD_BACKEND_URL,
            adminUsername="ee2x",
            adminPassword="ee2x",
            channel=DEFAULT_CHANNEL,
        ),
        PublishBackendEntry(
            id=DEFAULT_YUANHANG_BACKEND_ID,
            name=DEFAULT_YUANHANG_BACKEND_NAME,
            backendBaseUrl=DEFAULT_YUANHANG_BACKEND_URL,
            adminUsername="ee2x",
            adminPassword="ee2x",
            channel=DEFAULT_CHANNEL,
        ),
    ]


def _normalize_backend_entry(raw: Any, *, fallback_id: str) -> PublishBackendEntry | None:
    if not isinstance(raw, dict):
        return None
    backend_base_url = _normalize_url(
        raw.get("backendBaseUrl", raw.get("publicBaseUrl", "")),
    )
    if not backend_base_url:
        return None
    backend_id = str(raw.get("id", fallback_id)).strip() or fallback_id
    return PublishBackendEntry(
        id=backend_id,
        name=str(raw.get("name", backend_id)).strip() or backend_id,
        backendBaseUrl=backend_base_url,
        adminUsername=str(raw.get("adminUsername", "ee2x")).strip() or "ee2x",
        adminPassword=str(raw.get("adminPassword", "ee2x")) or "ee2x",
        channel=str(raw.get("channel", DEFAULT_CHANNEL)).strip() or DEFAULT_CHANNEL,
        publishToken=str(raw.get("publishToken", "")).strip(),
    )


def _legacy_backend_from_payload(payload: dict[str, Any]) -> PublishBackendEntry | None:
    backend_base_url = _normalize_url(
        payload.get("backendBaseUrl", payload.get("publicBaseUrl", "")),
    )
    if not backend_base_url:
        return None
    if backend_base_url == DEFAULT_MOD_BACKEND_URL:
        backend_id = DEFAULT_MOD_BACKEND_ID
        backend_name = DEFAULT_MOD_BACKEND_NAME
    elif backend_base_url == DEFAULT_YUANHANG_BACKEND_URL:
        backend_id = DEFAULT_YUANHANG_BACKEND_ID
        backend_name = DEFAULT_YUANHANG_BACKEND_NAME
    else:
        backend_id = "migrated"
        backend_name = str(payload.get("name", "迁移后端")).strip() or "迁移后端"
    return PublishBackendEntry(
        id=backend_id,
        name=backend_name,
        backendBaseUrl=backend_base_url,
        adminUsername=str(payload.get("adminUsername", "ee2x")).strip() or "ee2x",
        adminPassword=str(payload.get("adminPassword", "ee2x")) or "ee2x",
        channel=str(payload.get("channel", DEFAULT_CHANNEL)).strip() or DEFAULT_CHANNEL,
        publishToken=str(payload.get("publishToken", "")).strip(),
    )


def normalize_publish_backend_state(payload: dict[str, Any] | None) -> PublishBackendState:
    raw_payload = payload if isinstance(payload, dict) else {}
    normalized_map: dict[str, PublishBackendEntry] = {}
    ordered_ids: list[str] = []
    legacy_selected_backend_id = ""

    raw_backends = raw_payload.get("backends")
    if isinstance(raw_backends, list):
        for index, item in enumerate(raw_backends):
            backend = _normalize_backend_entry(item, fallback_id=f"backend-{index + 1}")
            if backend is None:
                continue
            normalized_map[backend.id] = backend
            ordered_ids.append(backend.id)
    else:
        legacy_backend = _legacy_backend_from_payload(raw_payload)
        if legacy_backend is not None:
            normalized_map[legacy_backend.id] = legacy_backend
            ordered_ids.append(legacy_backend.id)
            legacy_selected_backend_id = legacy_backend.id

    for default_backend in _default_backend_entries():
        existing = normalized_map.get(default_backend.id)
        if existing is None:
            normalized_map[default_backend.id] = default_backend
            ordered_ids.append(default_backend.id)
        else:
            normalized_map[default_backend.id] = PublishBackendEntry(
                id=default_backend.id,
                name=existing.name or default_backend.name,
                backendBaseUrl=existing.backendBaseUrl or default_backend.backendBaseUrl,
                adminUsername=existing.adminUsername or default_backend.adminUsername,
                adminPassword=existing.adminPassword or default_backend.adminPassword,
                channel=existing.channel or default_backend.channel,
                publishToken=existing.publishToken,
            )

    if not ordered_ids:
        ordered_ids = [DEFAULT_MOD_BACKEND_ID, DEFAULT_YUANHANG_BACKEND_ID]

    deduped_ids: list[str] = []
    seen: set[str] = set()
    for backend_id in ordered_ids:
        if backend_id in seen or backend_id not in normalized_map:
            continue
        deduped_ids.append(backend_id)
        seen.add(backend_id)

    if DEFAULT_MOD_BACKEND_ID in normalized_map and DEFAULT_MOD_BACKEND_ID not in seen:
        deduped_ids.insert(0, DEFAULT_MOD_BACKEND_ID)
        seen.add(DEFAULT_MOD_BACKEND_ID)
    if DEFAULT_YUANHANG_BACKEND_ID in normalized_map and DEFAULT_YUANHANG_BACKEND_ID not in seen:
        insert_index = 1 if deduped_ids and deduped_ids[0] == DEFAULT_MOD_BACKEND_ID else 0
        deduped_ids.insert(insert_index, DEFAULT_YUANHANG_BACKEND_ID)
        seen.add(DEFAULT_YUANHANG_BACKEND_ID)

    backends = [normalized_map[backend_id] for backend_id in deduped_ids]
    if not backends:
        backends = _default_backend_entries()

    selected_backend_id = str(raw_payload.get("selectedBackendId", "")).strip() or legacy_selected_backend_id
    valid_ids = {backend.id for backend in backends}
    if selected_backend_id not in valid_ids:
        if DEFAULT_MOD_BACKEND_ID in valid_ids:
            selected_backend_id = DEFAULT_MOD_BACKEND_ID
        else:
            selected_backend_id = backends[0].id

    return PublishBackendState(
        backends=backends,
        selectedBackendId=selected_backend_id,
    )


def load_publish_backend_state(config_path: Path, *, persist_if_changed: bool = True) -> PublishBackendState:
    payload = load_json(config_path, default={}) or {}
    state = normalize_publish_backend_state(payload)
    normalized_payload = state.to_dict()
    if persist_if_changed and payload != normalized_payload:
        save_json(config_path, normalized_payload)
    return state


def save_publish_backend_state(config_path: Path, state: PublishBackendState) -> None:
    save_json(config_path, state.to_dict())
