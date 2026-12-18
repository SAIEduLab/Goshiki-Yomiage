#!/usr/bin/env python3
"""
五色百人一首 詠み人（全100首＋序歌＝202クリップ × 2話者＝計404クリップ）
事前 VOICEVOX 短歌音声ベイク＆3層デジタル全数検証スクリプト

- 収録話者（デフォルト両方）:
  - metan    : 四国めたん（ノーマル, speaker_id=2, VOICEVOX:四国めたん） -> src-tauri/assets/audio/metan/*.ogg
  - zundamon : ずんだもん（ノーマル, speaker_id=3, VOICEVOX:ずんだもん） -> src-tauri/assets/audio/zundamon/*.ogg
- 元データ: src-tauri/src/data/{blue,pink,yellow,green,orange,joka}.rs
- 監査ログ: scripts/baked-readings-audit.json（全404クリップの発音モーラ列・アクセント句・
  句間ポーズ・ffprobe/volumedetect/silencedetect・発話速度・外れ値候補を話者別＆全体で網羅出力）

使用例:
  # 全2話者×202＝404クリップを標準設定（speedScale=0.70）で一括ベイク
  python scripts/bake-audio.py

  # ずんだもんだけ再ベイク／特定パラメータ変更
  python scripts/bake-audio.py --voices zundamon --speed-scale 0.72 --pause-kami 0.21

  # 特定の歌だけ部分再ベイク（歌番号・joka・clip_id いずれも可、カンマ/スペース両対応）
  python scripts/bake-audio.py --only 44,76
  python scripts/bake-audio.py --voices metan --only joka 001_kami

  # 特定の歌だけ読み/AquesTalkアクセント等を上書きするJSONを指定して再ベイク
  python scripts/bake-audio.py --only 44,76 --overrides scripts/audio-overrides.json

  # VOICEVOX 発音モーラ検証のみ（音声未出力）
  python scripts/bake-audio.py --dry-run-audit

  # 既存 OGG 全404ファイルの ffprobe / 波形品質検証のみ
  python scripts/bake-audio.py --verify-only

  # VOICEVOX run.exe を自動起動→ベイク→自動停止まで一括実行
  python scripts/bake-audio.py --launch-engine "%LOCALAPPDATA%\voicevox-engine\run.exe"
"""

from __future__ import annotations

import argparse
import array
import concurrent.futures
import json
import math
import os
import re
import statistics
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Any

# Windows コンソールでの UTF-8 出力を保証
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = REPO_ROOT / "src-tauri" / "src" / "data"
AUDIO_OUT_ROOT = REPO_ROOT / "src-tauri" / "assets" / "audio"
AUDIT_JSON_PATH = REPO_ROOT / "scripts" / "baked-readings-audit.json"

MIME_TYPE = "audio/ogg"

# 組み込み話者プロファイル（Rust `EmbeddedVoiceId` の camelCase 識別子と 1:1 一致）
VOICE_PROFILES: dict[str, dict[str, Any]] = {
    "metan": {
        "voice_id": "metan",
        "speaker_id": 2,
        "expected_speaker_name": "四国めたん",
        "expected_style_name": "ノーマル",
        "default_credit": "VOICEVOX:四国めたん",
    },
    "zundamon": {
        "voice_id": "zundamon",
        "speaker_id": 3,
        "expected_speaker_name": "ずんだもん",
        "expected_style_name": "ノーマル",
        "default_credit": "VOICEVOX:ずんだもん",
    },
}
VOICE_ORDER: tuple[str, ...] = ("metan", "zundamon")

# デフォルト短歌韻律チューニング定数（CLI引数で容易に変更可能）
# 実機試聴フィードバックに基づき、旧 0.88 の約 0.8 倍となる 0.70 を落ち着いた標準ベース速度に採用
DEFAULT_SPEED_SCALE = 0.70
DEFAULT_PITCH_SCALE = 0.0
DEFAULT_INTONATION_SCALE = 1.00
DEFAULT_VOLUME_SCALE = 1.0
DEFAULT_PRE_PHONEME_LENGTH = 0.07
DEFAULT_POST_PHONEME_LENGTH_KAMI = 0.24
DEFAULT_POST_PHONEME_LENGTH_SHIMO = 0.30
DEFAULT_PAUSE_MORA_KAMI_QUERY_SEC = 0.22  # speedScale=0.70 適用後 実効約 0.314 秒
DEFAULT_PAUSE_MORA_SHIMO_QUERY_SEC = 0.23  # speedScale=0.70 適用後 実効約 0.329 秒
OUTPUT_SAMPLING_RATE = 24000

# FFmpeg 発話区間 RMS 正規化・Opus エンコード設定（2話者404本で合計約9〜10MB・高音質軽量バランス）
TARGET_ACTIVE_RMS_DBFS = -15.5
LIMITER_CEILING_LINEAR = 0.794  # 約 -2.0 dBFS（Opus エンコード後のオーバーシュート込みで音割れゼロ保証）
DEFAULT_OPUS_BITRATE = "40k"
OPUS_SAMPLE_RATE = 48000

# 品質検証しきい値（speedScale=0.70 ベース速度・四国めたん＆ずんだもん両話者対応）
MIN_DURATION_SEC = 2.0
MAX_DURATION_SEC = 15.0
MIN_SEC_PER_MORA_SPEECH = 0.14
MAX_SEC_PER_MORA_SPEECH = 0.30
MAX_PEAK_DB = -0.5  # 音割れゼロ確認
MIN_MEAN_DB = -21.5
MAX_MEAN_DB = -12.0

# Katakana モーラ -> (consonant, vowel) テーブル（OpenJTalk誤読時の自動修復用）
MORA_PHONEME_MAP: dict[str, tuple[str | None, str]] = {
    "ア": (None, "a"), "イ": (None, "i"), "ウ": (None, "u"), "エ": (None, "e"), "オ": (None, "o"),
    "カ": ("k", "a"), "キ": ("k", "i"), "ク": ("k", "u"), "ケ": ("k", "e"), "コ": ("k", "o"),
    "サ": ("s", "a"), "シ": ("sh", "i"), "ス": ("s", "u"), "セ": ("s", "e"), "ソ": ("s", "o"),
    "タ": ("t", "a"), "チ": ("ch", "i"), "ツ": ("ts", "u"), "テ": ("t", "e"), "ト": ("t", "o"),
    "ナ": ("n", "a"), "ニ": ("n", "i"), "ヌ": ("n", "u"), "ネ": ("n", "e"), "ノ": ("n", "o"),
    "ハ": ("h", "a"), "ヒ": ("h", "i"), "フ": ("f", "u"), "ヘ": ("h", "e"), "ホ": ("h", "o"),
    "マ": ("m", "a"), "ミ": ("m", "i"), "ム": ("m", "u"), "メ": ("m", "e"), "モ": ("m", "o"),
    "ヤ": ("y", "a"), "ユ": ("y", "u"), "ヨ": ("y", "o"),
    "ラ": ("r", "a"), "リ": ("r", "i"), "ル": ("r", "u"), "レ": ("r", "e"), "ロ": ("r", "o"),
    "ワ": ("w", "a"), "ン": (None, "N"), "ッ": (None, "cl"),
    "ガ": ("g", "a"), "ギ": ("g", "i"), "グ": ("g", "u"), "ゲ": ("g", "e"), "ゴ": ("g", "o"),
    "ザ": ("z", "a"), "ジ": ("j", "i"), "ズ": ("z", "u"), "ゼ": ("z", "e"), "ゾ": ("z", "o"),
    "ダ": ("d", "a"), "デ": ("d", "e"), "ド": ("d", "o"),
    "バ": ("b", "a"), "ビ": ("b", "i"), "ブ": ("b", "u"), "ベ": ("b", "e"), "ボ": ("b", "o"),
    "パ": ("p", "a"), "ピ": ("p", "i"), "プ": ("p", "u"), "ペ": ("p", "e"), "ポ": ("p", "o"),
    "キャ": ("ky", "a"), "キュ": ("ky", "u"), "キョ": ("ky", "o"),
    "シャ": ("sh", "a"), "シュ": ("sh", "u"), "ショ": ("sh", "o"),
    "チャ": ("ch", "a"), "チュ": ("ch", "u"), "チョ": ("ch", "o"),
    "ニャ": ("ny", "a"), "ニュ": ("ny", "u"), "ニョ": ("ny", "o"),
    "ヒャ": ("hy", "a"), "ヒュ": ("hy", "u"), "ヒョ": ("hy", "o"),
    "ミャ": ("my", "a"), "ミュ": ("my", "u"), "ミョ": ("my", "o"),
    "リャ": ("ry", "a"), "リュ": ("ry", "u"), "リョ": ("ry", "o"),
    "ギャ": ("gy", "a"), "ギュ": ("gy", "u"), "ギョ": ("gy", "o"),
    "ジャ": ("j", "a"), "ジュ": ("j", "u"), "ジョ": ("j", "o"),
    "ビャ": ("by", "a"), "ビュ": ("by", "u"), "ビョ": ("by", "o"),
    "ピャ": ("py", "a"), "ピュ": ("py", "u"), "ピョ": ("py", "o"),
}

SMALL_COMBINING_KANA = set("ャュョァィゥェォ")
O_ROW_MORAS = {
    "オ", "コ", "ソ", "ト", "ノ", "ホ", "モ", "ヨ", "ロ",
    "ゴ", "ゾ", "ド", "ボ", "ポ",
    "キョ", "ショ", "チョ", "ニョ", "ヒョ", "ミョ", "リョ", "ギョ", "ジョ", "ビョ", "ピョ",
}


@dataclass(frozen=True)
class ProsodyConfig:
    speed_scale: float
    pitch_scale: float
    intonation_scale: float
    volume_scale: float
    pre_phoneme_length: float
    post_phoneme_kami: float
    post_phoneme_shimo: float
    pause_kami_query_sec: float
    pause_shimo_query_sec: float
    opus_bitrate: str


@dataclass(frozen=True)
class ClipSpec:
    clip_id: str  # e.g. "001_kami", "joka_shimo"
    filename: str  # e.g. "001_kami.ogg"
    target_kind: str  # "poem" | "joka"
    poem_id: int | None
    part: str  # "kami" | "shimo"
    color: str | None
    kanji: tuple[str, ...]
    modern_kana: tuple[str, ...]
    tts_reading: tuple[str, ...]


def parse_all_clips() -> list[ClipSpec]:
    """src-tauri/src/data/*.rs から全100首＋序歌（1話者あたり202クリップ）を厳密パースする。"""
    clips: list[ClipSpec] = []

    # 1. 序歌 (joka.rs)
    joka_txt = (DATA_DIR / "joka.rs").read_text(encoding="utf-8")
    mk = re.search(
        r"kami:\s*KamiVerseSeed\s*\{.*?"
        r'kanji:\s*\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\].*?'
        r'modern_kana:\s*\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\].*?'
        r'tts_reading:\s*\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\]',
        joka_txt,
        re.S,
    )
    ms = re.search(
        r"shimo:\s*ShimoVerseSeed\s*\{.*?"
        r'kanji:\s*\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\].*?'
        r'modern_kana:\s*\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\].*?'
        r'tts_reading:\s*\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\]',
        joka_txt,
        re.S,
    )
    if not mk or not ms:
        raise RuntimeError("joka.rs のパースに失敗しました")

    clips.append(
        ClipSpec(
            clip_id="joka_kami",
            filename="joka_kami.ogg",
            target_kind="joka",
            poem_id=None,
            part="kami",
            color=None,
            kanji=mk.groups()[0:3],
            modern_kana=mk.groups()[3:6],
            tts_reading=mk.groups()[6:9],
        )
    )
    clips.append(
        ClipSpec(
            clip_id="joka_shimo",
            filename="joka_shimo.ogg",
            target_kind="joka",
            poem_id=None,
            part="shimo",
            color=None,
            kanji=ms.groups()[0:2],
            modern_kana=ms.groups()[2:4],
            tts_reading=ms.groups()[4:6],
        )
    )

    # 2. 五色各20首 = 全100首
    poems_by_id: dict[
        int,
        tuple[
            str,
            tuple[str, ...],
            tuple[str, ...],
            tuple[str, ...],
            tuple[str, ...],
            tuple[str, ...],
            tuple[str, ...],
        ],
    ] = {}
    for color_file in ["blue", "pink", "yellow", "green", "orange"]:
        txt = (DATA_DIR / f"{color_file}.rs").read_text(encoding="utf-8")
        blocks = re.split(r"PoemSeed\s*\{", txt)[1:]
        if len(blocks) != 20:
            raise RuntimeError(f"{color_file}.rs の歌数が20ではありません: {len(blocks)}")
        for block in blocks:
            m_id = re.search(r"\bid:\s*(\d+)", block)
            m_k = re.search(
                r"kami:\s*KamiVerseSeed\s*\{.*?"
                r'kanji:\s*\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\].*?'
                r'modern_kana:\s*\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\].*?'
                r'tts_reading:\s*\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\]',
                block,
                re.S,
            )
            m_s = re.search(
                r"shimo:\s*ShimoVerseSeed\s*\{.*?"
                r'kanji:\s*\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\].*?'
                r'modern_kana:\s*\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\].*?'
                r'tts_reading:\s*\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\]',
                block,
                re.S,
            )
            if not m_id or not m_k or not m_s:
                raise RuntimeError(f"{color_file}.rs 内の PoemSeed パースに失敗しました")
            pid = int(m_id.group(1))
            if pid in poems_by_id:
                raise RuntimeError(f"歌番号 {pid} が重複しています")
            poems_by_id[pid] = (
                color_file,
                m_k.groups()[0:3],
                m_k.groups()[3:6],
                m_k.groups()[6:9],
                m_s.groups()[0:2],
                m_s.groups()[2:4],
                m_s.groups()[4:6],
            )

    expected_ids = set(range(1, 101))
    if set(poems_by_id.keys()) != expected_ids:
        missing = sorted(expected_ids - set(poems_by_id.keys()))
        raise RuntimeError(f"歌番号 1..=100 が欠損しています: {missing}")

    for pid in range(1, 101):
        color, kk, km, kt, sk, sm, st = poems_by_id[pid]
        clips.append(
            ClipSpec(
                clip_id=f"{pid:03d}_kami",
                filename=f"{pid:03d}_kami.ogg",
                target_kind="poem",
                poem_id=pid,
                part="kami",
                color=color,
                kanji=kk,
                modern_kana=km,
                tts_reading=kt,
            )
        )
        clips.append(
            ClipSpec(
                clip_id=f"{pid:03d}_shimo",
                filename=f"{pid:03d}_shimo.ogg",
                target_kind="poem",
                poem_id=pid,
                part="shimo",
                color=color,
                kanji=sk,
                modern_kana=sm,
                tts_reading=st,
            )
        )

    assert len(clips) == 202, f"期待クリップ数 202 に対して {len(clips)}"
    return clips


def parse_voices_arg(raw_voices: str) -> list[str]:
    selected: list[str] = []
    for token in raw_voices.split(","):
        v = token.strip().lower()
        if not v:
            continue
        if v not in VOICE_PROFILES:
            raise RuntimeError(f"未定義の voice が指定されました: {v!r} (候補: {', '.join(VOICE_ORDER)})")
        if v not in selected:
            selected.append(v)
    if not selected:
        raise RuntimeError("--voices が空です")
    return selected


def expand_only_filter(only_args: list[str], all_specs: list[ClipSpec]) -> set[str]:
    """--only 44,76 / --only joka / --only 044_kami などの柔軟指定を clip_id 集合へ展開する。"""
    valid_ids = {s.clip_id for s in all_specs}
    selected: set[str] = set()
    for raw in only_args:
        for token in raw.split(","):
            tok = token.strip().lower()
            if not tok:
                continue
            if tok == "joka":
                selected.update({"joka_kami", "joka_shimo"})
            elif tok.isdigit():
                pid = int(tok)
                if not (1 <= pid <= 100):
                    raise RuntimeError(f"--only の歌番号が 1..=100 の範囲外です: {tok}")
                selected.update({f"{pid:03d}_kami", f"{pid:03d}_shimo"})
            elif tok in valid_ids:
                selected.add(tok)
            else:
                raise RuntimeError(f"--only に不正なターゲットが指定されました: {tok!r}")
    if not selected:
        raise RuntimeError("--only の対象が空です")
    return selected


def hiragana_to_expected_moras(text: str) -> list[str]:
    """現代発音ひらがな（tts_reading）を VOICEVOX 比較用のカタカナモーラ列へ正規化する。"""
    kata_chars: list[str] = []
    for ch in text:
        if ch == "を":
            kata_chars.append("オ")
        elif ch == "ぢ":
            kata_chars.append("ジ")
        elif ch == "づ":
            kata_chars.append("ズ")
        elif "ぁ" <= ch <= "ん":
            kata_chars.append(chr(ord(ch) + 0x60))
        elif ch == "ー":
            kata_chars.append(ch)
        else:
            raise ValueError(f"tts_reading に想定外の文字が含まれています: {ch!r} in {text!r}")

    moras: list[str] = []
    for ch in kata_chars:
        if ch in SMALL_COMBINING_KANA and moras:
            moras[-1] = moras[-1] + ch
        else:
            moras.append(ch)
    return moras


def compare_moras(expected: list[str], actual: list[str]) -> tuple[str, list[dict[str, Any]]]:
    """期待モーラ列と VOICEVOX 実出力モーラ列を比較する。"""
    if expected == actual:
        return "exact", []
    if len(expected) != len(actual):
        return "mismatch", [
            {
                "kind": "length_mismatch",
                "expected_len": len(expected),
                "actual_len": len(actual),
                "expected": "".join(expected),
                "actual": "".join(actual),
            }
        ]
    diffs: list[dict[str, Any]] = []
    all_long_o = True
    for i, (e, a) in enumerate(zip(expected, actual)):
        if e == a:
            continue
        is_long_o = i > 0 and e == "ウ" and a == "オ" and expected[i - 1] in O_ROW_MORAS
        diffs.append(
            {
                "index": i,
                "expected": e,
                "actual": a,
                "prev_mora": expected[i - 1] if i > 0 else None,
                "kind": "phonetic_long_o" if is_long_o else "unexpected_mora",
            }
        )
        if not is_long_o:
            all_long_o = False
    return ("phonetic_long_o" if all_long_o else "mismatch"), diffs


class VoicevoxClient:
    def __init__(self, base_url: str) -> None:
        self.base_url = base_url.rstrip("/")

    def get_json(self, path: str) -> Any:
        req = urllib.request.Request(f"{self.base_url}{path}", method="GET")
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def post_bytes(self, path: str, params: dict[str, Any] | None = None, body: Any = None) -> bytes:
        url = f"{self.base_url}{path}"
        if params:
            url += "?" + urllib.parse.urlencode(params)
        data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else b""
        headers = {"Content-Type": "application/json"} if body is not None else {}
        req = urllib.request.Request(url, data=data, headers=headers, method="POST")
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.read()

    def post_json(self, path: str, params: dict[str, Any] | None = None, body: Any = None) -> Any:
        return json.loads(self.post_bytes(path, params=params, body=body).decode("utf-8"))

    def resolve_speaker(self, speaker_id: int) -> tuple[str, str, str, str]:
        """speaker_id から (engine_version, speaker_name, style_name, credit_text) を解決する。"""
        version = str(self.get_json("/version"))
        speakers = self.get_json("/speakers")
        for s in speakers:
            for st in s.get("styles", []):
                if st.get("id") == speaker_id:
                    name = str(s["name"])
                    style = str(st["name"])
                    uuid = str(s["speaker_uuid"])
                    credit = f"VOICEVOX:{name}"
                    try:
                        info = self.get_json(f"/speaker_info?speaker_uuid={uuid}&resource_format=url")
                        m = re.search(r"「(VOICEVOX:[^」]+)」", str(info.get("policy", "")))
                        if m:
                            credit = m.group(1)
                    except Exception:
                        pass
                    return version, name, style, credit
        raise RuntimeError(f"speaker_id={speaker_id} が VOICEVOX /speakers に存在しません")

    def accent_phrases(self, text: str, speaker_id: int, is_kana: bool = False) -> list[dict[str, Any]]:
        return self.post_json(
            "/accent_phrases",
            params={"text": text, "speaker": speaker_id, "is_kana": "true" if is_kana else "false"},
        )

    def mora_data(self, accent_phrases: list[dict[str, Any]], speaker_id: int) -> list[dict[str, Any]]:
        return self.post_json("/mora_data", params={"speaker": speaker_id}, body=accent_phrases)

    def audio_query_template(self, speaker_id: int) -> dict[str, Any]:
        return self.post_json("/audio_query", params={"text": "あ", "speaker": speaker_id})

    def synthesis(self, query: dict[str, Any], speaker_id: int) -> bytes:
        return self.post_bytes("/synthesis", params={"speaker": speaker_id}, body=query)


def extract_moras(accent_phrases: list[dict[str, Any]]) -> list[str]:
    return [str(m["text"]) for ap in accent_phrases for m in ap["moras"]]


def repair_accent_phrases_moras(
    client: VoicevoxClient,
    base_aps: list[dict[str, Any]],
    expected_moras: list[str],
    speaker_id: int,
) -> list[dict[str, Any]]:
    """OpenJTalk が誤読したモーラを直接修復し、/mora_data で自然なピッチと音素長を再計算する。"""
    actual_moras = extract_moras(base_aps)
    if len(actual_moras) == len(expected_moras):
        repaired = json.loads(json.dumps(base_aps))
        idx = 0
        for ap in repaired:
            for mora in ap["moras"]:
                exp = expected_moras[idx]
                if mora["text"] != exp:
                    if exp not in MORA_PHONEME_MAP:
                        raise RuntimeError(f"未定義モーラ修復要求: {exp!r}")
                    cons, vow = MORA_PHONEME_MAP[exp]
                    mora["text"] = exp
                    mora["consonant"] = cons
                    mora["consonant_length"] = 0.05 if cons is not None else None
                    mora["vowel"] = vow
                    mora["vowel_length"] = 0.12
                idx += 1
        return client.mora_data(repaired, speaker_id)

    accent_pos = min(2, len(expected_moras))
    kana_str = "".join(expected_moras[:accent_pos]) + "'" + "".join(expected_moras[accent_pos:])
    aps = client.accent_phrases(kana_str, speaker_id, is_kana=True)
    return client.mora_data(aps, speaker_id)


def build_ku_accent_phrases(
    client: VoicevoxClient,
    kanji_ku: str,
    tts_ku: str,
    speaker_id: int,
    aquestalk_override: str | None = None,
) -> tuple[list[dict[str, Any]], str, str, list[dict[str, Any]]]:
    """1句分の accent_phrases を構築する（自然アクセント優先＋1モーラ誤読ゼロ保証）。"""
    expected = hiragana_to_expected_moras(tts_ku)

    if aquestalk_override:
        aps_ov = client.accent_phrases(aquestalk_override, speaker_id, is_kana=True)
        status_ov, diffs_ov = compare_moras(expected, extract_moras(aps_ov))
        if status_ov == "mismatch":
            raise RuntimeError(
                f"オーバーライド AquesTalk 仮名が tts_reading と不一致です: "
                f"override={aquestalk_override!r}, expected={''.join(expected)!r}, "
                f"actual={''.join(extract_moras(aps_ov))!r}"
            )
        return aps_ov, "override_aquestalk", status_ov, diffs_ov

    aps_k = client.accent_phrases(kanji_ku, speaker_id)
    status_k, diffs_k = compare_moras(expected, extract_moras(aps_k))
    if status_k == "exact":
        return aps_k, "kanji_exact", status_k, diffs_k

    aps_t = client.accent_phrases(tts_ku, speaker_id)
    status_t, diffs_t = compare_moras(expected, extract_moras(aps_t))
    if status_t == "exact":
        return aps_t, "tts_exact", status_t, diffs_t

    if status_k == "phonetic_long_o":
        return aps_k, "kanji_phonetic_long_o", status_k, diffs_k

    if status_t == "phonetic_long_o":
        return aps_t, "tts_phonetic_long_o", status_t, diffs_t

    repaired = repair_accent_phrases_moras(client, aps_t, expected, speaker_id)
    status_r, diffs_r = compare_moras(expected, extract_moras(repaired))
    if status_r != "exact":
        raise RuntimeError(
            f"モーラ修復後も不一致が残存しました: kanji={kanji_ku!r}, tts={tts_ku!r}, "
            f"expected={''.join(expected)!r}, actual={''.join(extract_moras(repaired))!r}"
        )
    return repaired, "mora_repaired", status_r, diffs_r


def build_clip_query(
    client: VoicevoxClient,
    template_query: dict[str, Any],
    spec: ClipSpec,
    speaker_id: int,
    cfg: ProsodyConfig,
    clip_override: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """上の句（3句）または下の句（2句）の短歌韻律 AudioQuery とモーラ監査情報を構築する。"""
    ov = clip_override or {}
    speed_scale = float(ov.get("speed_scale", cfg.speed_scale))
    pitch_scale = float(ov.get("pitch_scale", cfg.pitch_scale))
    intonation_scale = float(ov.get("intonation_scale", cfg.intonation_scale))
    pause_sec = float(
        ov.get(
            "pause_mora_sec",
            cfg.pause_kami_query_sec if spec.part == "kami" else cfg.pause_shimo_query_sec,
        )
    )
    post_len = float(
        ov.get(
            "post_phoneme_length",
            cfg.post_phoneme_kami if spec.part == "kami" else cfg.post_phoneme_shimo,
        )
    )
    tts_override = ov.get("tts_reading")
    tts_kus = tuple(tts_override) if tts_override is not None else spec.tts_reading
    aquestalk_kus: list[str | None] = ov.get("aquestalk_kus", [None] * len(tts_kus))

    combined_aps: list[dict[str, Any]] = []
    pause_indices: list[int] = []
    strategies: list[str] = []
    expected_moras_all: list[str] = []
    ku_statuses: list[str] = []

    for i, (kanji_ku, tts_ku, aq_ov) in enumerate(zip(spec.kanji, tts_kus, aquestalk_kus)):
        aps, strategy, ku_status, _ = build_ku_accent_phrases(
            client, kanji_ku, tts_ku, speaker_id, aquestalk_override=aq_ov
        )
        strategies.append(strategy)
        ku_statuses.append(ku_status)
        expected_moras_all.extend(hiragana_to_expected_moras(tts_ku))
        for ap in aps:
            ap["pause_mora"] = None
            ap["is_interrogative"] = False
        combined_aps.extend(aps)
        if i < len(tts_kus) - 1:
            pause_indices.append(len(combined_aps) - 1)
            combined_aps[-1]["pause_mora"] = {
                "text": "、",
                "consonant": None,
                "consonant_length": None,
                "vowel": "pau",
                "vowel_length": pause_sec,
                "pitch": 0.0,
            }

    # 句をまたぐ自然なピッチ・音素長を再計算した上で、句間 pause_mora 長を短歌基準値に確定
    combined_aps = client.mora_data(combined_aps, speaker_id)
    for idx in pause_indices:
        combined_aps[idx]["pause_mora"] = {
            "text": "、",
            "consonant": None,
            "consonant_length": None,
            "vowel": "pau",
            "vowel_length": pause_sec,
            "pitch": 0.0,
        }

    actual_moras_all = extract_moras(combined_aps)
    clip_status, clip_diffs = compare_moras(expected_moras_all, actual_moras_all)
    if clip_status == "mismatch":
        raise RuntimeError(
            f"[{spec.clip_id}] 最終モーラ検証失敗: expected={''.join(expected_moras_all)!r}, "
            f"actual={''.join(actual_moras_all)!r}, diffs={clip_diffs}"
        )

    query = json.loads(json.dumps(template_query))
    query["accent_phrases"] = combined_aps
    query["speedScale"] = speed_scale
    query["pitchScale"] = pitch_scale
    query["intonationScale"] = intonation_scale
    query["volumeScale"] = cfg.volume_scale
    query["prePhonemeLength"] = cfg.pre_phoneme_length
    query["postPhonemeLength"] = post_len
    query["outputSamplingRate"] = OUTPUT_SAMPLING_RATE
    query["outputStereo"] = False

    pause_query_secs = [
        round(float(combined_aps[idx]["pause_mora"]["vowel_length"]), 4) for idx in pause_indices
    ]
    pause_effective_secs = [round(p / speed_scale, 4) for p in pause_query_secs]

    ap_summary = [
        {
            "text": "".join(str(m["text"]) for m in ap["moras"]),
            "accent": int(ap["accent"]),
            "pause_mora_sec": (
                round(float(ap["pause_mora"]["vowel_length"]), 4)
                if ap.get("pause_mora") is not None
                else None
            ),
            "is_interrogative": bool(ap.get("is_interrogative", False)),
        }
        for ap in combined_aps
    ]

    mora_info = {
        "source_strategies_per_ku": strategies,
        "ku_match_statuses": ku_statuses,
        "expected_katakana": "".join(expected_moras_all),
        "actual_moras": "".join(actual_moras_all),
        "mora_count": len(actual_moras_all),
        "mora_match_status": clip_status,
        "mora_diffs": clip_diffs,
        "accent_phrases": ap_summary,
        "pause_mora_lengths_query_sec": pause_query_secs,
        "pause_mora_lengths_effective_sec": pause_effective_secs,
        "pre_phoneme_effective_sec": round(cfg.pre_phoneme_length / speed_scale, 4),
        "post_phoneme_effective_sec": round(post_len / speed_scale, 4),
    }
    return query, mora_info


def compute_active_speech_gain_db(wav_path: Path) -> tuple[float, float]:
    """
    16-bit PCM WAV から無音区間（<-40 dBFS）を除いた発話区間 RMS を厳密算出し、
    全404クリップ（2話者・上下句の長さ差に関わらず）で均一な体感音量になる線形ゲイン(dB)とWAV尺を返す。
    """
    with wave.open(str(wav_path), "rb") as wf:
        sr = wf.getframerate()
        nframes = wf.getnframes()
        sampwidth = wf.getsampwidth()
        nch = wf.getnchannels()
        if sampwidth != 2 or nch != 1:
            raise RuntimeError(f"想定外WAV形式: sampwidth={sampwidth}, channels={nch}")
        raw = wf.readframes(nframes)

    samples = array.array("h")
    samples.frombytes(raw)
    wav_dur = nframes / float(sr)

    frame_len = max(1, int(sr * 0.02))
    silence_thresh_sq = (0.01 * 32768.0) ** 2
    active_frame_energies: list[float] = []

    for start in range(0, len(samples), frame_len):
        chunk = samples[start : start + frame_len]
        if not chunk:
            continue
        mean_sq = sum(s * s for s in chunk) / float(len(chunk))
        if mean_sq >= silence_thresh_sq:
            active_frame_energies.append(mean_sq)

    if not active_frame_energies:
        raise RuntimeError(f"発話区間が検出できませんでした（無音WAV）: {wav_path}")

    active_rms = math.sqrt(sum(active_frame_energies) / float(len(active_frame_energies)))
    active_dbfs = 20.0 * math.log10(max(active_rms, 1.0) / 32768.0)
    gain_db = max(-6.0, min(12.0, TARGET_ACTIVE_RMS_DBFS - active_dbfs))
    return gain_db, wav_dur


def encode_wav_to_ogg_opus(wav_bytes: bytes, out_ogg: Path, bitrate: str) -> None:
    """WAV バイト列を発話区間RMS線形正規化＋リミッタ（音割れゼロ・余韻保持）で OGG Opus 48k mono へ変換する。"""
    out_ogg.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        wav_path = Path(td) / "in.wav"
        wav_path.write_bytes(wav_bytes)

        gain_db, wav_dur = compute_active_speech_gain_db(wav_path)
        fade_dur = 0.05
        fade_start = max(0.0, wav_dur - fade_dur)
        af = (
            f"volume={gain_db:.3f}dB,"
            f"alimiter=limit={LIMITER_CEILING_LINEAR}:attack=3:release=50:level=false,"
            f"aresample={OPUS_SAMPLE_RATE},"
            f"afade=t=out:st={fade_start:.4f}:d={fade_dur:.4f},"
            f"apad=pad_dur=0.05,"
            f"asetpts=PTS-STARTPTS"
        )

        p2 = subprocess.run(
            [
                "ffmpeg",
                "-hide_banner",
                "-y",
                "-i",
                str(wav_path),
                "-af",
                af,
                "-ac",
                "1",
                "-ar",
                str(OPUS_SAMPLE_RATE),
                "-c:a",
                "libopus",
                "-b:a",
                bitrate,
                "-vbr",
                "on",
                "-application",
                "audio",
                str(out_ogg),
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
        )
        if p2.returncode != 0:
            raise RuntimeError(f"ffmpeg opus encode failed for {out_ogg.name}: {p2.stderr}")


def inspect_ogg_file(ogg_path: Path) -> dict[str, Any]:
    """ffprobe + volumedetect + silencedetect で単体音声ファイルの品質を完全計測する。"""
    if not ogg_path.is_file():
        raise RuntimeError(f"音声ファイルが存在しません: {ogg_path}")

    raw = ogg_path.read_bytes()
    size_bytes = len(raw)
    ogg_magic_ok = size_bytes >= 36 and raw[:4] == b"OggS" and b"OpusHead" in raw[:64]

    pr = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=format_name,duration,start_time,size,bit_rate:stream=codec_name,sample_rate,channels",
            "-of",
            "json",
            str(ogg_path),
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    if pr.returncode != 0:
        raise RuntimeError(f"ffprobe failed for {ogg_path.name}: {pr.stderr}")
    pdata = json.loads(pr.stdout)
    streams = pdata.get("streams", [])
    fmt = pdata.get("format", {})
    if not streams:
        raise RuntimeError(f"ストリームが存在しません: {ogg_path.name}")
    st0 = streams[0]
    codec = str(st0.get("codec_name", ""))
    sample_rate = int(st0.get("sample_rate", 0))
    channels = int(st0.get("channels", 0))
    format_name = str(fmt.get("format_name", ""))
    duration_sec = round(float(fmt.get("duration", 0.0)), 4)
    start_time_sec = float(fmt.get("start_time", 0.0) or 0.0)
    decoded_end_sec = max(0.0, duration_sec - max(0.0, start_time_sec))

    an = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-i",
            str(ogg_path),
            "-af",
            "volumedetect,silencedetect=noise=-40dB:d=0.04",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    if an.returncode != 0:
        raise RuntimeError(f"ffmpeg analyze failed for {ogg_path.name}: {an.stderr}")
    stderr = an.stderr

    m_mean = re.search(r"mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB", stderr)
    m_max = re.search(r"max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB", stderr)
    if not m_mean or not m_max:
        raise RuntimeError(f"volumedetect parse failed for {ogg_path.name}")
    mean_db = float(m_mean.group(1))
    max_db = float(m_max.group(1))

    silence_starts = [float(x) for x in re.findall(r"silence_start:\s*(\d+(?:\.\d+)?)", stderr)]
    silence_ends = [
        (float(a), float(b))
        for a, b in re.findall(
            r"silence_end:\s*(\d+(?:\.\d+)?)\s*\|\s*silence_duration:\s*(\d+(?:\.\d+)?)", stderr
        )
    ]

    leading_silence_sec = 0.0
    if silence_starts and silence_starts[0] <= 0.03 and silence_ends:
        leading_silence_sec = round(silence_ends[0][0], 4)

    trailing_silence_sec = 0.0
    if silence_starts:
        last_start = silence_starts[-1]
        if len(silence_ends) < len(silence_starts):
            trailing_silence_sec = round(max(0.0, decoded_end_sec - last_start), 4)
        elif silence_ends and abs(silence_ends[-1][0] - decoded_end_sec) <= 0.08:
            trailing_silence_sec = round(silence_ends[-1][1], 4)

    clipping_free = max_db <= MAX_PEAK_DB
    duration_ok = MIN_DURATION_SEC <= duration_sec <= MAX_DURATION_SEC
    volume_ok = MIN_MEAN_DB <= mean_db <= MAX_MEAN_DB
    codec_ok = (
        format_name == "ogg"
        and codec == "opus"
        and channels == 1
        and sample_rate == OPUS_SAMPLE_RATE
    )
    leading_ok = leading_silence_sec <= 0.50
    tail_intact = 0.04 <= trailing_silence_sec <= 1.00

    return {
        "bytes": size_bytes,
        "ogg_magic_ok": ogg_magic_ok,
        "format_name": format_name,
        "codec": codec,
        "sample_rate": sample_rate,
        "channels": channels,
        "duration_sec": duration_sec,
        "mean_volume_db": mean_db,
        "max_volume_db": max_db,
        "leading_silence_sec": leading_silence_sec,
        "trailing_silence_sec": trailing_silence_sec,
        "clipping_free": clipping_free,
        "duration_ok": duration_ok,
        "volume_ok": volume_ok,
        "codec_ok": codec_ok,
        "leading_silence_ok": leading_ok,
        "tail_intact": tail_intact,
        "all_audio_checks_passed": all(
            [ogg_magic_ok, clipping_free, duration_ok, volume_ok, codec_ok, leading_ok, tail_intact]
        ),
    }


def wait_for_voicevox(url: str, timeout_sec: float = 60.0) -> None:
    deadline = time.time() + timeout_sec
    last_err: Exception | None = None
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{url.rstrip('/')}/version", timeout=3) as resp:
                if resp.status == 200:
                    return
        except Exception as exc:
            last_err = exc
        time.sleep(0.5)
    raise RuntimeError(f"VOICEVOX エンジン起動タイムアウト ({url}): {last_err}")


def compute_mora_audit(records: list[dict[str, Any]]) -> dict[str, Any]:
    exact_cnt = sum(1 for r in records if r["mora_match_status"] == "exact")
    long_o_cnt = sum(1 for r in records if r["mora_match_status"] == "phonetic_long_o")
    mismatch_cnt = sum(1 for r in records if r["mora_match_status"] == "mismatch")
    return {
        "exact_matches": exact_cnt,
        "phonetic_long_o_matches": long_o_cnt,
        "unexpected_mismatches": mismatch_cnt,
        "phonetic_long_o_clips": [
            {
                "voice": r["voice"],
                "clip_id": r["clip_id"],
                "tts_reading": r["tts_reading"],
                "expected_katakana": r["expected_katakana"],
                "actual_moras": r["actual_moras"],
                "diffs": r["mora_diffs"],
            }
            for r in records
            if r["mora_match_status"] == "phonetic_long_o"
        ],
    }


def compute_audio_audit(records: list[dict[str, Any]]) -> dict[str, Any]:
    total_bytes = sum(r["audio"]["bytes"] for r in records)
    durs = [r["audio"]["duration_sec"] for r in records]
    spms = [r["audio"]["sec_per_mora_speech"] for r in records]
    means = [r["audio"]["mean_volume_db"] for r in records]
    maxes = [r["audio"]["max_volume_db"] for r in records]
    failed_audio = [
        f"{r['voice']}/{r['clip_id']}"
        for r in records
        if not r["audio"]["all_audio_checks_passed"]
    ]
    return {
        "total_bytes": total_bytes,
        "total_mb": round(total_bytes / (1024 * 1024), 3),
        "min_duration_sec": min(durs),
        "max_duration_sec": max(durs),
        "mean_duration_sec": round(statistics.mean(durs), 4),
        "min_sec_per_mora_speech": min(spms),
        "max_sec_per_mora_speech": max(spms),
        "mean_sec_per_mora_speech": round(statistics.mean(spms), 4),
        "stdev_sec_per_mora_speech": round(statistics.pstdev(spms), 4),
        "min_mean_volume_db": min(means),
        "max_mean_volume_db": max(means),
        "max_peak_volume_db": max(maxes),
        "failed_audio_clips": failed_audio,
    }


def compute_outliers(records: list[dict[str, Any]]) -> dict[str, Any]:
    def _compact(r: dict[str, Any]) -> dict[str, Any]:
        return {
            "voice": r["voice"],
            "clip_id": r["clip_id"],
            "relative_path": r["relative_path"],
            "tts_reading": r["tts_reading"],
            "actual_moras": r["actual_moras"],
            "duration_sec": r["audio"]["duration_sec"],
            "sec_per_mora_speech": r["audio"]["sec_per_mora_speech"],
            "mean_volume_db": r["audio"]["mean_volume_db"],
            "max_volume_db": r["audio"]["max_volume_db"],
            "trailing_silence_sec": r["audio"]["trailing_silence_sec"],
        }

    by_spm = sorted(records, key=lambda r: r["audio"]["sec_per_mora_speech"])
    by_dur = sorted(records, key=lambda r: r["audio"]["duration_sec"])
    by_vol = sorted(records, key=lambda r: r["audio"]["mean_volume_db"])
    by_peak = sorted(records, key=lambda r: r["audio"]["max_volume_db"], reverse=True)
    return {
        "fastest_sec_per_mora_top5": [_compact(r) for r in by_spm[:5]],
        "slowest_sec_per_mora_top5": [_compact(r) for r in by_spm[-5:][::-1]],
        "shortest_duration_top5": [_compact(r) for r in by_dur[:5]],
        "longest_duration_top5": [_compact(r) for r in by_dur[-5:][::-1]],
        "quietest_mean_volume_top5": [_compact(r) for r in by_vol[:5]],
        "loudest_mean_volume_top5": [_compact(r) for r in by_vol[-5:][::-1]],
        "highest_peak_volume_top5": [_compact(r) for r in by_peak[:5]],
    }


def summarize_all(
    all_records: list[dict[str, Any]],
    voice_meta_map: dict[str, dict[str, Any]],
    vv_version: str,
    cfg: ProsodyConfig,
    dry_run: bool,
) -> tuple[dict[str, Any], dict[str, Any], bool]:
    voices_present = [v for v in VOICE_ORDER if any(r["voice"] == v for r in all_records)]
    voice_summaries: dict[str, Any] = {}
    outliers_by_voice: dict[str, Any] = {}

    total_mora = compute_mora_audit(all_records)
    all_passed = total_mora["unexpected_mismatches"] == 0
    has_audio = not dry_run and all("audio" in r for r in all_records)

    for v in voices_present:
        vrecs = [r for r in all_records if r["voice"] == v]
        vm = voice_meta_map[v]
        vs: dict[str, Any] = {
            "voice_id": v,
            "speaker_id": vm["speaker_id"],
            "speaker_name": vm["speaker_name"],
            "style_name": vm["style_name"],
            "credit_text": vm["credit_text"],
            "clip_count": len(vrecs),
            "mora_audit": compute_mora_audit(vrecs),
        }
        if has_audio:
            va = compute_audio_audit(vrecs)
            vs["audio_audit"] = va
            outliers_by_voice[v] = compute_outliers(vrecs)
            all_passed = all_passed and len(va["failed_audio_clips"]) == 0
        voice_summaries[v] = vs

    combined_credit = " / ".join(voice_meta_map[v]["credit_text"] for v in voices_present)
    summary: dict[str, Any] = {
        "generated_at_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "voicevox_version": vv_version,
        "mime_type": MIME_TYPE,
        "dry_run": dry_run,
        "voice_count": len(voices_present),
        "total_clip_count": len(all_records),
        "combined_credit_text": combined_credit,
        "prosody_params": {
            "speed_scale": cfg.speed_scale,
            "pitch_scale": cfg.pitch_scale,
            "intonation_scale": cfg.intonation_scale,
            "volume_scale": cfg.volume_scale,
            "pre_phoneme_length_sec": cfg.pre_phoneme_length,
            "post_phoneme_length_kami_sec": cfg.post_phoneme_kami,
            "post_phoneme_length_shimo_sec": cfg.post_phoneme_shimo,
            "pause_mora_kami_query_sec": cfg.pause_kami_query_sec,
            "pause_mora_shimo_query_sec": cfg.pause_shimo_query_sec,
            "active_rms_target_dbfs": TARGET_ACTIVE_RMS_DBFS,
            "limiter_ceiling_linear": LIMITER_CEILING_LINEAR,
            "opus_bitrate": cfg.opus_bitrate,
            "opus_sample_rate": OPUS_SAMPLE_RATE,
        },
        "voices": voice_summaries,
        "mora_audit": total_mora,
    }

    outliers: dict[str, Any] = {}
    if has_audio:
        total_audio = compute_audio_audit(all_records)
        summary["audio_audit"] = total_audio
        all_passed = all_passed and len(total_audio["failed_audio_clips"]) == 0
        outliers = {
            "overall": compute_outliers(all_records),
            "by_voice": outliers_by_voice,
        }

    summary["all_checks_passed"] = all_passed
    return summary, outliers, all_passed


def main() -> int:
    parser = argparse.ArgumentParser(
        description="五色百人一首 詠み人（四国めたん＋ずんだもん 計404クリップ）VOICEVOX 音声ベイク＆全数監査"
    )
    parser.add_argument("--url", default="http://127.0.0.1:50021", help="VOICEVOX Engine URL")
    parser.add_argument(
        "--launch-engine", default=None, help="一時起動する VOICEVOX run.exe のパス（終了時に自動停止）"
    )
    parser.add_argument(
        "--voices",
        default="metan,zundamon",
        help="対象話者（カンマ区切り: metan,zundamon / metan / zundamon）",
    )
    parser.add_argument(
        "--speaker-id",
        type=int,
        default=None,
        help="単一話者実行時に VOICEVOX 話者スタイルIDを上書き指定",
    )
    parser.add_argument("--speed-scale", type=float, default=DEFAULT_SPEED_SCALE, help="話速ベース倍率")
    parser.add_argument("--pitch-scale", type=float, default=DEFAULT_PITCH_SCALE, help="音高オフセット")
    parser.add_argument(
        "--intonation-scale", type=float, default=DEFAULT_INTONATION_SCALE, help="抑揚スケール"
    )
    parser.add_argument(
        "--pause-kami", type=float, default=DEFAULT_PAUSE_MORA_KAMI_QUERY_SEC, help="上の句 句間 pause_mora 秒数"
    )
    parser.add_argument(
        "--pause-shimo", type=float, default=DEFAULT_PAUSE_MORA_SHIMO_QUERY_SEC, help="下の句 句間 pause_mora 秒数"
    )
    parser.add_argument(
        "--post-kami", type=float, default=DEFAULT_POST_PHONEME_LENGTH_KAMI, help="上の句 末尾余韻秒数"
    )
    parser.add_argument(
        "--post-shimo", type=float, default=DEFAULT_POST_PHONEME_LENGTH_SHIMO, help="下の句 末尾余韻秒数"
    )
    parser.add_argument("--bitrate", default=DEFAULT_OPUS_BITRATE, help="Opus ビットレート (例: 40k, 48k)")
    parser.add_argument("--overrides", default=None, help="特定クリップの読み/韻律個別上書き JSON パス")
    parser.add_argument("--out-dir", default=str(AUDIO_OUT_ROOT), help="音声出力ルートディレクトリ")
    parser.add_argument("--audit-out", default=str(AUDIT_JSON_PATH), help="監査 JSON 出力パス")
    parser.add_argument("--dry-run-audit", action="store_true", help="VOICEVOX 発音モーラ検証のみ実行（音声未出力）")
    parser.add_argument("--verify-only", action="store_true", help="既存 OGG ファイルの ffprobe/波形検証のみ実行")
    parser.add_argument(
        "--only",
        nargs="*",
        default=None,
        help="部分再ベイク対象（例: --only 44,76 / --only joka / --only 001_kami）",
    )
    parser.add_argument(
        "--workers", type=int, default=min(8, os.cpu_count() or 4), help="FFmpeg 並列ワーカー数"
    )
    args = parser.parse_args()

    selected_voices = parse_voices_arg(args.voices)
    if args.speaker_id is not None and len(selected_voices) != 1:
        raise RuntimeError("--speaker-id 上書きは --voices で1話者のみ指定したときに利用してください")

    cfg = ProsodyConfig(
        speed_scale=args.speed_scale,
        pitch_scale=args.pitch_scale,
        intonation_scale=args.intonation_scale,
        volume_scale=DEFAULT_VOLUME_SCALE,
        pre_phoneme_length=DEFAULT_PRE_PHONEME_LENGTH,
        post_phoneme_kami=args.post_kami,
        post_phoneme_shimo=args.post_shimo,
        pause_kami_query_sec=args.pause_kami,
        pause_shimo_query_sec=args.pause_shimo,
        opus_bitrate=args.bitrate,
    )

    overrides: dict[str, Any] = {}
    if args.overrides:
        overrides = json.loads(Path(args.overrides).read_text(encoding="utf-8"))

    out_root = Path(args.out_dir)
    audit_out = Path(args.audit_out)
    all_specs = parse_all_clips()
    if args.only:
        only_set = expand_only_filter(args.only, all_specs)
        specs = [s for s in all_specs if s.clip_id in only_set]
    else:
        specs = all_specs

    if args.verify_only:
        tasks = [(v, s) for v in selected_voices for s in specs]
        print(f"[verify-only] {len(tasks)} ファイルを検証中 ({out_root}, voices={selected_voices})...")

        def _inspect_pair(pair: tuple[str, ClipSpec]) -> tuple[str, str, dict[str, Any]]:
            v, s = pair
            metrics = inspect_ogg_file(out_root / v / s.filename)
            mora_cnt = sum(len(hiragana_to_expected_moras(ku)) for ku in s.tts_reading)
            pause_cnt = 2 if s.part == "kami" else 1
            pause_sec = cfg.pause_kami_query_sec if s.part == "kami" else cfg.pause_shimo_query_sec
            post_sec = cfg.post_phoneme_kami if s.part == "kami" else cfg.post_phoneme_shimo
            non_speech = (cfg.pre_phoneme_length + post_sec + pause_cnt * pause_sec) / cfg.speed_scale
            speech_dur = max(0.1, float(metrics["duration_sec"]) - non_speech)
            spm = round(speech_dur / mora_cnt, 4)
            spm_ok = MIN_SEC_PER_MORA_SPEECH <= spm <= MAX_SEC_PER_MORA_SPEECH
            metrics["sec_per_mora_speech"] = spm
            metrics["sec_per_mora_ok"] = spm_ok
            metrics["all_audio_checks_passed"] = bool(metrics["all_audio_checks_passed"] and spm_ok)
            return v, s.clip_id, metrics

        with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as ex:
            results = list(ex.map(_inspect_pair, tasks))
        failed = [(f"{v}/{cid}", r) for v, cid, r in results if not r["all_audio_checks_passed"]]
        total_bytes = sum(r["bytes"] for _, _, r in results)
        durs = [r["duration_sec"] for _, _, r in results]
        spms = [r["sec_per_mora_speech"] for _, _, r in results]
        means = [r["mean_volume_db"] for _, _, r in results]
        maxes = [r["max_volume_db"] for _, _, r in results]
        print(
            f"[verify-only] 完了: {len(results)} files, total={total_bytes / (1024 * 1024):.3f} MB, "
            f"duration={min(durs):.2f}s..{max(durs):.2f}s, "
            f"sec/mora={min(spms):.4f}..{max(spms):.4f}, "
            f"mean_vol={min(means):.1f}..{max(means):.1f}dB, max_peak={max(maxes):.1f}dB, "
            f"failed={len(failed)}"
        )
        if failed:
            for key, r in failed[:15]:
                print("  FAILED:", key, r)
            return 1
        return 0

    engine_proc: subprocess.Popen[bytes] | None = None
    try:
        if args.launch_engine:
            parsed = urllib.parse.urlparse(args.url)
            host = parsed.hostname or "127.0.0.1"
            port = str(parsed.port or 50021)
            print(f"[engine] 起動中: {args.launch_engine} ({host}:{port})")
            engine_proc = subprocess.Popen(
                [args.launch_engine, "--host", host, "--port", port, "--output_log_utf8"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            wait_for_voicevox(args.url, timeout_sec=60.0)
        else:
            wait_for_voicevox(args.url, timeout_sec=10.0)

        client = VoicevoxClient(args.url)
        vv_version = ""
        voice_meta_map: dict[str, dict[str, Any]] = {}

        for v in selected_voices:
            prof = VOICE_PROFILES[v]
            sid = args.speaker_id if args.speaker_id is not None else int(prof["speaker_id"])
            vv_version, sname, style_name, credit = client.resolve_speaker(sid)
            if args.speaker_id is None and (
                sname != prof["expected_speaker_name"] or style_name != prof["expected_style_name"]
            ):
                raise RuntimeError(
                    f"話者不一致 ({v}): expected=({prof['expected_speaker_name']}, {prof['expected_style_name']}), "
                    f"actual=({sname}, {style_name})"
                )
            voice_meta_map[v] = {
                "voice_id": v,
                "speaker_id": sid,
                "speaker_name": sname,
                "style_name": style_name,
                "credit_text": credit,
            }
            print(
                f"[voicevox] v{vv_version} | voice={v} | 話者: {sname} ({style_name}, id={sid}) "
                f"| {credit} | speed={cfg.speed_scale}, intonation={cfg.intonation_scale}, "
                f"pause=({cfg.pause_kami_query_sec}/{cfg.pause_shimo_query_sec}), bitrate={cfg.opus_bitrate}"
            )

        t0 = time.time()
        new_records: list[dict[str, Any]] = []
        encode_futures: list[tuple[int, concurrent.futures.Future[dict[str, Any]]]] = []
        total_jobs = len(selected_voices) * len(specs)
        done_jobs = 0

        with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
            for v in selected_voices:
                sid = int(voice_meta_map[v]["speaker_id"])
                template_query = client.audio_query_template(sid)
                voice_dir = out_root / v

                for spec in specs:
                    clip_ov = overrides.get(f"{v}/{spec.clip_id}", overrides.get(spec.clip_id))
                    query, mora_info = build_clip_query(
                        client, template_query, spec, sid, cfg, clip_override=clip_ov
                    )
                    rel_path = f"{v}/{spec.filename}"
                    rec: dict[str, Any] = {
                        "voice": v,
                        "clip_id": spec.clip_id,
                        "filename": spec.filename,
                        "relative_path": rel_path,
                        "target": (
                            {
                                "kind": "poem",
                                "voice": v,
                                "poemId": spec.poem_id,
                                "part": spec.part,
                            }
                            if spec.target_kind == "poem"
                            else {"kind": "joka", "voice": v, "part": spec.part}
                        ),
                        "color": spec.color,
                        "kanji": list(spec.kanji),
                        "modern_kana": list(spec.modern_kana),
                        "tts_reading": list(spec.tts_reading),
                        **mora_info,
                    }
                    new_records.append(rec)

                    if not args.dry_run_audit:
                        wav_bytes = client.synthesis(query, sid)
                        out_ogg = voice_dir / spec.filename

                        def _encode_and_inspect(wb: bytes, path: Path, br: str) -> dict[str, Any]:
                            encode_wav_to_ogg_opus(wb, path, br)
                            return inspect_ogg_file(path)

                        fut = pool.submit(_encode_and_inspect, wav_bytes, out_ogg, cfg.opus_bitrate)
                        encode_futures.append((len(new_records) - 1, fut))

                    done_jobs += 1
                    if done_jobs % 25 == 0 or done_jobs == total_jobs:
                        elapsed = time.time() - t0
                        mode = "dry-run" if args.dry_run_audit else "synth"
                        print(f"[{mode}] {done_jobs}/{total_jobs} 完了 ({v}/{spec.clip_id}, {elapsed:.1f}s)")

            for rec_idx, fut in encode_futures:
                audio_metrics = fut.result()
                rec = new_records[rec_idx]
                dur = float(audio_metrics["duration_sec"])
                mora_cnt = int(rec["mora_count"])
                non_speech = (
                    float(rec["pre_phoneme_effective_sec"])
                    + float(rec["post_phoneme_effective_sec"])
                    + sum(float(x) for x in rec["pause_mora_lengths_effective_sec"])
                )
                speech_dur = max(0.1, dur - non_speech)
                spm_speech = round(speech_dur / mora_cnt, 4)
                spm_ok = MIN_SEC_PER_MORA_SPEECH <= spm_speech <= MAX_SEC_PER_MORA_SPEECH
                rec["audio"] = {
                    **audio_metrics,
                    "speech_duration_est_sec": round(speech_dur, 4),
                    "sec_per_mora_total": round(dur / mora_cnt, 4),
                    "sec_per_mora_speech": spm_speech,
                    "sec_per_mora_ok": spm_ok,
                    "all_audio_checks_passed": bool(
                        audio_metrics["all_audio_checks_passed"] and spm_ok
                    ),
                }

        # 部分再ベイク（--only または単一 --voices）時は既存の監査 JSON にマージして404本整合を維持
        final_records = new_records
        merged_voice_meta = dict(voice_meta_map)
        is_partial = bool(args.only) or set(selected_voices) != set(VOICE_ORDER)
        if is_partial and not args.dry_run_audit and audit_out.is_file():
            existing = json.loads(audit_out.read_text(encoding="utf-8"))
            for v, vs in existing.get("summary", {}).get("voices", {}).items():
                if v not in merged_voice_meta:
                    merged_voice_meta[v] = {
                        "voice_id": v,
                        "speaker_id": vs["speaker_id"],
                        "speaker_name": vs["speaker_name"],
                        "style_name": vs["style_name"],
                        "credit_text": vs["credit_text"],
                    }
            existing_map = {
                (r["voice"], r["clip_id"]): r
                for r in existing.get("clips", [])
                if "voice" in r
            }
            for r in new_records:
                existing_map[(r["voice"], r["clip_id"])] = r
            ordered = [
                existing_map[(v, s.clip_id)]
                for v in VOICE_ORDER
                for s in all_specs
                if (v, s.clip_id) in existing_map
            ]
            if ordered:
                final_records = ordered

        summary, outliers, all_passed = summarize_all(
            final_records, merged_voice_meta, vv_version, cfg, args.dry_run_audit
        )

        if not args.dry_run_audit or not is_partial:
            audit_out.parent.mkdir(parents=True, exist_ok=True)
            audit_payload = {
                "summary": summary,
                "outliers": outliers,
                "clips": final_records,
            }
            audit_out.write_text(
                json.dumps(audit_payload, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
            print(f"[audit] 書き出し完了: {audit_out}")

        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0 if all_passed else 1
    finally:
        if engine_proc is not None:
            print("[engine] 一時起動した VOICEVOX エンジンを停止中...")
            engine_proc.terminate()
            try:
                engine_proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                engine_proc.kill()
                engine_proc.wait(timeout=5)
            print("[engine] 停止完了")


if __name__ == "__main__":
    raise SystemExit(main())
