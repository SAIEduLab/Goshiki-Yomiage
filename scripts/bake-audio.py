#!/usr/bin/env python3
r"""
五色百人一首 詠み人（全100首＋序歌＝202クリップ × 3話者 × 2スタイル＝計1212クリップ）
事前 VOICEVOX 短歌音声ベイク＆3層デジタル全数検証スクリプト

- 収録話者（デフォルト全て）:
  - metan    : 四国めたん（トーク: ノーマル id=2 / ハミング: ノーマル id=3002, VOICEVOX:四国めたん）
  - zundamon : ずんだもん（トーク: ノーマル id=3 / ハミング: ノーマル id=3003, VOICEVOX:ずんだもん）
  - ritsu    : 波音リツ（トーク: ノーマル id=9 / 歌唱専用モデル: ノーマル id=6000, VOICEVOX:波音リツ）
- 収録スタイル（--style polite | competitive | all）:
  - polite      : 丁寧読み（トークAPI）-> src-tauri/assets/audio/{metan,zundamon,ritsu}/*.ogg
  - competitive : 競技リズム（ハミング/歌唱API、教師: 波音リツ id=6000, VOICEVOX:波音リツ）
                  -> src-tauri/assets/audio/{metan_competitive,zundamon_competitive,ritsu_competitive}/*.ogg
- 元データ: src-tauri/src/data/{blue,pink,yellow,green,orange,joka}.rs
- 監査ログ: scripts/baked-readings-audit.json（全1212クリップの発音モーラ・音素・
  ffprobe/volumedetect/silencedetect・発話速度・外れ値候補をスタイル＆話者別・全体で網羅出力）

使用例:
  # 競技リズム 3話者×202＝606クリップを一括ベイク（既存の丁寧読み606本は変更しない）
  python scripts/bake-audio.py --style competitive

  # 代表サンプルのみ競技リズム試作（歌番号・joka・clip_id いずれも可）
  python scripts/bake-audio.py --style competitive --only joka,1,3,17,44,76,87,100

  # 既存 OGG 全1212ファイルの ffprobe / 波形品質検証のみ
  python scripts/bake-audio.py --verify-only

  # VOICEVOX run.exe を自動起動→ベイク→自動停止まで一括実行
  python scripts/bake-audio.py --style competitive --launch-engine "%APPDATA%\voicevox\vvpp-engines\VOICEVOX_Engine+*\run.exe"
"""

from __future__ import annotations

import argparse
import array
import concurrent.futures
import glob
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
        "singer_id": 3002,
        "competitive_high_midi": 62.5,  # 302.3 Hz（丁寧読み中央値と一致する腹の据わった中音域）
        "expected_speaker_name": "四国めたん",
        "expected_style_name": "ノーマル",
        "default_credit": "VOICEVOX:四国めたん",
    },
    "zundamon": {
        "voice_id": "zundamon",
        "speaker_id": 3,
        "singer_id": 3003,
        "competitive_high_midi": 64.0,  # 329.6 Hz（キンキン感を抑えた明朗で落ち着いた張り域）
        "expected_speaker_name": "ずんだもん",
        "expected_style_name": "ノーマル",
        "default_credit": "VOICEVOX:ずんだもん",
    },
    "ritsu": {
        "voice_id": "ritsu",
        "speaker_id": 9,
        "singer_id": 6000,
        "competitive_high_midi": 60.0,  # 261.6 Hz（波音リツ丁寧読み中央値238.5Hzに近い落ち着いた中低音域・歌唱専用モデル）
        "expected_speaker_name": "波音リツ",
        "expected_style_name": "ノーマル",
        "default_credit": "VOICEVOX:波音リツ",
    },
}
VOICE_ORDER: tuple[str, ...] = ("metan", "zundamon", "ritsu")
STYLE_ORDER: tuple[str, ...] = ("polite", "competitive")

# 競技リズム（全日本かるた協会 公式5・3・1・6方式 2音一直線朗詠＋息圧LPFにんじん型余韻）定数
COMPETITIVE_TEACHER_SPEAKER_ID = 6000
COMPETITIVE_TEACHER_EXPECTED_NAME = "波音リツ"
COMPETITIVE_TEACHER_EXPECTED_STYLE = "ノーマル"
COMPETITIVE_TEACHER_CREDIT = "VOICEVOX:波音リツ"
VOICEVOX_SING_FPS = 93.75  # 24000 / 256

# 2音一直線音程設計（歌頭1・4句は -2.8半音、連結句頭2・3・5句は -1.6半音から一定高音へ滑らかに接続）
COMPETITIVE_SONG_HEAD_DROP_ST = 2.8
COMPETITIVE_LINK_HEAD_DROP_ST = 1.6
COMPETITIVE_LEAD_SILENCE_SEC = 0.14  # 先頭子音の十分なヘッドルーム確保用
COMPETITIVE_TAIL_SILENCE_SEC = 0.16
COMPETITIVE_BARE_VOWEL_KU_SEP_SEC = 0.0853  # 裸母音開始句境界のみ 8フレーム(85ms)の無声声門リセット（偽子音防止）

# 公式 5・3・1・6 方式 拍・伸ばし・余韻設計（上の句 約5.8〜6.4秒 / 下の句 本体約4.5秒＋余韻約2.5秒）
COMPETITIVE_KAMI_NORMAL_MORA_SEC = 0.205
COMPETITIVE_KAMI_JIAMARI_MORA_SEC = 0.190
COMPETITIVE_KAMI_OYAMA_NORMAL_MORA_SEC = 0.212
COMPETITIVE_KAMI_OYAMA_JIAMARI_MORA_SEC = 0.198
COMPETITIVE_KAMI_HEAD_MORA_SEC = 0.215
COMPETITIVE_KU1_LONG_SEC = 0.92
COMPETITIVE_KU2_SHORT_SEC = 0.60
COMPETITIVE_KU2_OYAMA_LONG_SEC = 0.94
COMPETITIVE_KU3_PRE_SHORT_SEC = 0.60
COMPETITIVE_KU3_TAIL_SEC = 0.90

COMPETITIVE_SHIMO_NORMAL_MORA_SEC = 0.205
COMPETITIVE_SHIMO_JIAMARI_MORA_SEC = 0.190
COMPETITIVE_SHIMO_HEAD_MORA_SEC = 0.215
COMPETITIVE_KU4_MID_SHORT_SEC = 0.60
COMPETITIVE_KU4_LONG_SEC = 0.92
COMPETITIVE_KU5_PRE_SHORT_SEC = 0.60
COMPETITIVE_KU5_PENULT_SEC = 0.205
COMPETITIVE_SHIMO_YOIN_SEC = 2.52

# 全日本かるた協会 公式『競技かるた読手テキスト（令和7年4月改訂版）』全101首 伸ばし位置テーブル
# 1) 大山札6首（1句目末伸ばしなし・2句目まで一気に読み2句目末を長く伸ばす）
OYAMA_POEM_IDS: frozenset[int] = frozenset({11, 15, 31, 50, 64, 76})

# 2) 上の句3句目 最後2字前を伸ばす必須例外3首
KU3_STRETCH_BEFORE_LAST2_MANDATORY_IDS: frozenset[int] = frozenset({8, 83, 93})

# 3) 上の句3句目 最後1字前／2字前どちらでも可の22首（公式テキスト一覧表記に準拠し2字前を採用）
KU3_STRETCH_EITHER_1_OR_2_IDS: frozenset[int] = frozenset({
    7, 13, 15, 17, 20, 24, 27, 28, 30, 41, 42,
    46, 48, 49, 50, 51, 62, 73, 79, 86, 88, 95,
})
KU3_STRETCH_BEFORE_LAST2_ALL_IDS: frozenset[int] = (
    KU3_STRETCH_BEFORE_LAST2_MANDATORY_IDS | KU3_STRETCH_EITHER_1_OR_2_IDS
)

# 4) 下の句5句目 最後3字前を伸ばす例外11首（「もがな」「思へ」「思ふ」「なくに」「ものを」）
KU5_STRETCH_BEFORE_LAST3_IDS: frozenset[int] = frozenset({
    14, 20, 25, 34, 49, 54, 56, 63, 74, 77, 80,
})

# 5) 全101首 4句目途中伸ばし位置（hiragana_to_expected_moras 0始まりインデックス）
KU4_MID_STRETCH_MORA_IDX: dict[int | str, int] = {
    "joka": 2,
    1: 1, 2: 2, 3: 4, 4: 2, 5: 1, 6: 3, 7: 3, 8: 1, 9: 2, 10: 2,
    11: 3, 12: 3, 13: 2, 14: 4, 15: 1, 16: 3, 17: 1, 18: 2, 19: 2, 20: 1,
    21: 4, 22: 1, 23: 2, 24: 3, 25: 2, 26: 1, 27: 3, 28: 3, 29: 1, 30: 3,
    31: 3, 32: 3, 33: 4, 34: 2, 35: 2, 36: 2, 37: 3, 38: 2, 39: 3, 40: 2,
    41: 1, 42: 2, 43: 3, 44: 3, 45: 1, 46: 3, 47: 3, 48: 3, 49: 2, 50: 2,
    51: 2, 52: 1, 53: 2, 54: 2, 55: 2, 56: 1, 57: 4, 58: 3, 59: 3, 60: 1,
    61: 1, 62: 1, 63: 3, 64: 3, 65: 2, 66: 3, 67: 3, 68: 4, 69: 3, 70: 3,
    71: 2, 72: 3, 73: 3, 74: 4, 75: 2, 76: 3, 77: 3, 78: 2, 79: 4, 80: 3,
    81: 1, 82: 2, 83: 2, 84: 2, 85: 2, 86: 4, 87: 1, 88: 1, 89: 3, 90: 3,
    91: 2, 92: 3, 93: 2, 94: 3, 95: 1, 96: 3, 97: 2, 98: 3, 99: 1, 100: 1,
}

# 競技ハミング合成での歴史的仮名遣い由来オ段長音（「てふ／けふ／あふ」由来の厳密8クリップのみ）
# 動詞語尾「おもう／さそう／かよう／おうる／とう／おおう」や語境界「の・うら」はそのまま ウ を維持する
COMPETITIVE_PHONETIC_LONG_O_REPLACEMENTS: dict[str, tuple[tuple[str, str], ...]] = {
    "002_shimo": (("ちょう", "ちょお"),),
    "010_shimo": (("おうさか", "おおさか"),),
    "025_kami": (("おうさか", "おおさか"),),
    "041_kami": (("ちょう", "ちょお"),),
    "054_shimo": (("きょう", "きょお"),),
    "056_shimo": (("おうこと", "おおこと"),),
    "061_shimo": (("きょう", "きょお"),),
    "062_shimo": (("おうさか", "おおさか"),),
}

# デフォルト短歌韻律チューニング定数（丁寧読み・CLI引数で容易に変更可能）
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

# FFmpeg 発話区間 RMS 正規化・Opus エンコード設定（全1212本で合計約37.5MiB・高音質軽量バランス）
TARGET_ACTIVE_RMS_DBFS = -15.5
LIMITER_CEILING_LINEAR = 0.794  # 約 -2.0 dBFS（Opus エンコード後のオーバーシュート込みで音割れゼロ保証）
DEFAULT_OPUS_BITRATE = "40k"
OPUS_SAMPLE_RATE = 48000

# 品質検証しきい値（丁寧読み / 競技リズム別）
MIN_DURATION_SEC = 2.0
MAX_DURATION_SEC = 15.0
MIN_SEC_PER_MORA_SPEECH = 0.14
MAX_SEC_PER_MORA_SPEECH = 0.30

COMPETITIVE_MIN_DURATION_KAMI_SEC = 5.4
COMPETITIVE_MAX_DURATION_KAMI_SEC = 6.9
COMPETITIVE_MIN_DURATION_SHIMO_SEC = 6.6
COMPETITIVE_MAX_DURATION_SHIMO_SEC = 7.9
COMPETITIVE_MIN_SEC_PER_MORA_KAMI = 0.26
COMPETITIVE_MAX_SEC_PER_MORA_KAMI = 0.41
COMPETITIVE_MIN_SEC_PER_MORA_SHIMO = 0.38
COMPETITIVE_MAX_SEC_PER_MORA_SHIMO = 0.56
COMPETITIVE_MAX_LEADING_SILENCE_SEC = 0.35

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


def parse_style_arg(raw_style: str) -> list[str]:
    val = raw_style.strip().lower()
    if val == "all":
        return list(STYLE_ORDER)
    if val in STYLE_ORDER:
        return [val]
    raise RuntimeError(f"未定義の --style が指定されました: {raw_style!r} (候補: polite, competitive, all)")


def subdir_for_voice_style(voice: str, style: str) -> str:
    if style == "polite":
        return voice
    if style == "competitive":
        return f"{voice}_competitive"
    raise RuntimeError(f"未定義の style です: {style!r}")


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

    def resolve_singer(self, singer_id: int) -> tuple[str, str, str, str]:
        """singer_id から (engine_version, singer_name, style_name, credit_text) を解決する。"""
        version = str(self.get_json("/version"))
        singers = self.get_json("/singers")
        for s in singers:
            for st in s.get("styles", []):
                if st.get("id") == singer_id:
                    name = str(s["name"])
                    style = str(st["name"])
                    uuid = str(s["speaker_uuid"])
                    credit = f"VOICEVOX:{name}"
                    try:
                        info = self.get_json(f"/singer_info?speaker_uuid={uuid}&resource_format=url")
                        m = re.search(r"「(VOICEVOX:[^」]+)」", str(info.get("policy", "")))
                        if m:
                            credit = m.group(1)
                    except Exception:
                        pass
                    return version, name, style, credit
        raise RuntimeError(f"singer_id={singer_id} が VOICEVOX /singers に存在しません")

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

    def sing_frame_audio_query(self, score: dict[str, Any], teacher_speaker_id: int) -> dict[str, Any]:
        return self.post_json(
            "/sing_frame_audio_query",
            params={"speaker": teacher_speaker_id},
            body=score,
        )

    def frame_synthesis(self, query: dict[str, Any], singer_id: int) -> bytes:
        return self.post_bytes("/frame_synthesis", params={"speaker": singer_id}, body=query)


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


def sec_to_sing_frames(sec: float) -> int:
    return max(1, int(round(sec * VOICEVOX_SING_FPS)))


def expected_phonemes_for_moras(moras: list[str]) -> list[str]:
    """カタカナモーラ列を VOICEVOX ソング音素列へ展開する（誤読ゼロ機械検証用）。"""
    phonemes: list[str] = []
    for mora in moras:
        if mora not in MORA_PHONEME_MAP:
            raise RuntimeError(f"競技リズム合成で未定義モーラを検出: {mora!r}")
        cons, vow = MORA_PHONEME_MAP[mora]
        if cons is not None:
            phonemes.append(cons)
        phonemes.append(vow)
    return phonemes


def apply_competitive_long_o(clip_id: str, tts_ku: str) -> str:
    """歴史的仮名遣い由来のオ段長音8クリップのみハミング歌唱用かなの「う」を「お」へ変換する。"""
    result = tts_ku
    for src, dst in COMPETITIVE_PHONETIC_LONG_O_REPLACEMENTS.get(clip_id, ()):
        result = result.replace(src, dst)
    return result


def midi_to_hz(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))


def competitive_linguistic_mora_factor(mora: str, is_before_stretch: bool) -> float:
    """非伸ばし部の機械的等拍感を和らげる微細アゴーギク係数（±6%程度）。"""
    cons, vow = MORA_PHONEME_MAP[mora]
    factor = 1.0
    if cons is None:
        factor *= 0.95
    elif cons in ("ts", "ch", "sh", "s", "k", "t", "p"):
        factor *= 1.04
    elif cons in ("r", "y", "w"):
        factor *= 0.97
    if vow in ("a", "o"):
        factor *= 1.02
    elif vow in ("i", "u"):
        factor *= 0.98
    if is_before_stretch:
        factor *= 1.04
    return max(0.92, min(1.08, factor))


def build_competitive_mora_plan(
    spec: ClipSpec,
    clip_override: dict[str, Any] | None = None,
) -> tuple[list[dict[str, Any]], list[str], list[str]]:
    """
    全日本かるた協会 公式『競技かるた読手テキスト（令和7年4月改訂版）』の5・3・1・6方式に基づく
    全101首モーラ計画を構築する（大山札6首・3句例外3+22首・5句例外11首・全101首4句途中伸ばし対応）。
    """
    ov = clip_override or {}
    tts_override = ov.get("tts_reading")
    tts_kus = tuple(tts_override) if tts_override is not None else spec.tts_reading

    pid = spec.poem_id
    is_shimo = spec.part == "shimo"
    is_oyama = (pid in OYAMA_POEM_IDS) if pid is not None else False
    ku3_last2 = (pid in KU3_STRETCH_BEFORE_LAST2_ALL_IDS) if pid is not None else False
    ku5_last3 = (pid in KU5_STRETCH_BEFORE_LAST3_IDS) if pid is not None else False
    ku4_key: int | str = "joka" if pid is None else pid
    ku4_mid = KU4_MID_STRETCH_MORA_IDX[ku4_key]

    plan: list[dict[str, Any]] = []
    expected_moras_all: list[str] = []
    sing_moras_all: list[str] = []

    for ku_idx, tts_ku in enumerate(tts_kus):
        expected_ku_moras = hiragana_to_expected_moras(tts_ku)
        sing_ku_text = apply_competitive_long_o(spec.clip_id, tts_ku)
        moras = hiragana_to_expected_moras(sing_ku_text)
        expected_moras_all.extend(expected_ku_moras)
        sing_moras_all.extend(moras)

        n = len(moras)
        ends_with_n = n >= 2 and moras[-1] == "ン"
        expected_len = 7 if (is_shimo or ku_idx == 1) else 5

        if not is_shimo:
            base_dur = (
                COMPETITIVE_KAMI_NORMAL_MORA_SEC
                if n <= expected_len
                else COMPETITIVE_KAMI_JIAMARI_MORA_SEC
            )
            if is_oyama and ku_idx in (0, 1):
                base_dur = (
                    COMPETITIVE_KAMI_OYAMA_NORMAL_MORA_SEC
                    if n <= expected_len
                    else COMPETITIVE_KAMI_OYAMA_JIAMARI_MORA_SEC
                )
            head_dur = COMPETITIVE_KAMI_HEAD_MORA_SEC
        else:
            base_dur = (
                COMPETITIVE_SHIMO_NORMAL_MORA_SEC
                if n <= expected_len
                else COMPETITIVE_SHIMO_JIAMARI_MORA_SEC
            )
            head_dur = COMPETITIVE_SHIMO_HEAD_MORA_SEC

        ku_head_low = not (not is_shimo and is_oyama and ku_idx == 1)
        is_song_head = ku_idx == 0

        ku3_pre_idx = (n - 3) if (ku3_last2 and n >= 4) else (n - 2)
        ku5_pre_idx = (n - 4) if (ku5_last3 and n >= 5) else (n - 3)

        stretch_indices: set[int] = set()
        if not is_shimo:
            if ku_idx == 0 and not is_oyama:
                stretch_indices.add(n - 1)
            elif ku_idx == 1:
                stretch_indices.add(n - 1)
            elif ku_idx == 2:
                stretch_indices.add(ku3_pre_idx)
                stretch_indices.add(n - 1)
        else:
            if ku_idx == 0:
                stretch_indices.add(ku4_mid)
                stretch_indices.add(n - 1)
            else:
                stretch_indices.add(ku5_pre_idx)
                stretch_indices.add(n - 1)

        for i, m in enumerate(moras):
            pitch_kind = "high"
            if i == 0 and ku_head_low:
                pitch_kind = "song_head" if is_song_head else "link_head"

            role = "normal"
            is_before_st = (i + 1) in stretch_indices
            dur = (head_dur if pitch_kind != "high" else base_dur) * competitive_linguistic_mora_factor(
                m, is_before_st
            )

            if not is_shimo:
                if ku_idx == 0:
                    if not is_oyama:
                        if ends_with_n and i == n - 2:
                            dur = 0.26
                            role = "ku1_pre_n"
                        elif i == n - 1:
                            dur = COMPETITIVE_KU1_LONG_SEC - (0.08 if ends_with_n else 0.0)
                            role = "ku1_long"
                elif ku_idx == 1:
                    target_ku2_end = COMPETITIVE_KU2_OYAMA_LONG_SEC if is_oyama else COMPETITIVE_KU2_SHORT_SEC
                    if ends_with_n and i == n - 2:
                        dur = 0.24
                        role = "ku2_pre_n"
                    elif i == n - 1:
                        dur = target_ku2_end - (0.06 if ends_with_n else 0.0)
                        role = "ku2_long" if is_oyama else "ku2_short"
                else:
                    if i == ku3_pre_idx:
                        dur = COMPETITIVE_KU3_PRE_SHORT_SEC
                        role = "ku3_pre"
                    elif i == n - 1:
                        if ends_with_n:
                            dur = COMPETITIVE_KU3_TAIL_SEC - 0.10
                            role = "kami_tail_n"
                        else:
                            dur = COMPETITIVE_KU3_TAIL_SEC
                            role = "kami_tail"
                    elif ends_with_n and i == n - 2 and i != ku3_pre_idx:
                        dur = 0.25
                        role = "kami_tail_pre_n"
            else:
                if ku_idx == 0:
                    if i == ku4_mid:
                        dur = COMPETITIVE_KU4_MID_SHORT_SEC
                        role = "ku4_mid"
                    elif ends_with_n and i == n - 2 and i != ku4_mid:
                        dur = 0.26
                        role = "ku4_pre_n"
                    elif i == n - 1:
                        dur = COMPETITIVE_KU4_LONG_SEC - (0.08 if ends_with_n else 0.0)
                        role = "ku4_long"
                else:
                    if i == ku5_pre_idx:
                        dur = COMPETITIVE_KU5_PRE_SHORT_SEC
                        role = "ku5_pre"
                    elif i == n - 1:
                        if ends_with_n:
                            dur = COMPETITIVE_SHIMO_YOIN_SEC - 0.14
                            role = "shimo_yoin_n"
                        else:
                            dur = COMPETITIVE_SHIMO_YOIN_SEC
                            role = "shimo_yoin"
                    elif i == n - 2:
                        if ends_with_n:
                            dur = 0.28
                            role = "shimo_yoin_pre_n"
                        else:
                            dur = COMPETITIVE_KU5_PENULT_SEC * competitive_linguistic_mora_factor(m, True)
                            role = "ku5_penult"
                    elif i > ku5_pre_idx:
                        dur = COMPETITIVE_KU5_PENULT_SEC * competitive_linguistic_mora_factor(m, False)
                        role = "ku5_penult"

            plan.append(
                {
                    "ku_idx": ku_idx,
                    "mora_idx": i,
                    "ku_len": n,
                    "mora": m,
                    "pitch_kind": pitch_kind,
                    "dur": dur,
                    "role": role,
                    "is_ku_boundary": i == 0 and ku_idx > 0 and ku_head_low,
                    "is_stretch": role
                    in ("ku1_long", "ku2_short", "ku2_long", "ku3_pre", "ku4_mid", "ku4_long", "ku5_pre"),
                    "next_is_stretch": (i + 1) in stretch_indices,
                }
            )

    return plan, expected_moras_all, sing_moras_all


def build_competitive_score(
    spec: ClipSpec,
    high_midi: float,
    clip_override: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], list[dict[str, Any]], list[str], list[str], list[float], float]:
    """2音一直線朗詠用 VOICEVOX ソング楽譜を構築する（子音無傷保護のため裸母音句境界のみ極小休符）。"""
    ov = clip_override or {}
    eff_high_midi = float(ov.get("high_midi", high_midi))
    high_key = int(round(eff_high_midi))
    song_head_key = int(round(eff_high_midi - COMPETITIVE_SONG_HEAD_DROP_ST))
    link_head_key = int(round(eff_high_midi - COMPETITIVE_LINK_HEAD_DROP_ST))

    plan, expected_moras_all, sing_moras_all = build_competitive_mora_plan(spec, clip_override=clip_override)
    notes: list[dict[str, Any]] = [
        {"key": None, "frame_length": sec_to_sing_frames(COMPETITIVE_LEAD_SILENCE_SEC), "lyric": ""}
    ]
    pause_secs: list[float] = []

    for item in plan:
        cons, _ = MORA_PHONEME_MAP[str(item["mora"])]
        if item["is_ku_boundary"] and cons is None:
            sep_frames = max(8, int(round(COMPETITIVE_BARE_VOWEL_KU_SEP_SEC * VOICEVOX_SING_FPS)))
            notes.append({"key": None, "frame_length": sep_frames, "lyric": ""})
            pause_secs.append(round(sep_frames / VOICEVOX_SING_FPS, 4))

        pk = str(item["pitch_kind"])
        if pk == "song_head":
            key = song_head_key
        elif pk == "link_head":
            key = link_head_key
        else:
            key = high_key
        notes.append(
            {
                "key": key,
                "frame_length": sec_to_sing_frames(float(item["dur"])),
                "lyric": str(item["mora"]),
            }
        )

    notes.append({"key": None, "frame_length": sec_to_sing_frames(COMPETITIVE_TAIL_SILENCE_SEC), "lyric": ""})
    return {"notes": notes}, plan, expected_moras_all, sing_moras_all, pause_secs, eff_high_midi


def map_exact_phoneme_spans(
    fq: dict[str, Any],
    mora_items: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """fq['phonemes'] へ各モーラの子音・母音フレーム区間を 0 フレーム誤差で厳密対応づける。"""
    raw_ph = fq.get("phonemes", [])
    non_pau: list[tuple[int, int, str]] = []
    cur = 0
    for p in raw_ph:
        fl = int(p["frame_length"])
        ph = str(p["phoneme"])
        if ph != "pau":
            non_pau.append((cur, cur + fl, ph))
        cur += fl

    mapped: list[dict[str, Any]] = []
    pi = 0
    for item in mora_items:
        cons, vow = MORA_PHONEME_MAP[str(item["mora"])]
        cons_span = None
        if cons is not None:
            if pi >= len(non_pau) or non_pau[pi][2] != cons:
                raise RuntimeError(
                    f"音素フレーム同期不一致(子音): expected={cons!r}, "
                    f"actual={non_pau[pi] if pi < len(non_pau) else 'EOF'}"
                )
            cons_span = (non_pau[pi][0], non_pau[pi][1], cons)
            pi += 1
        if pi >= len(non_pau) or non_pau[pi][2] != vow:
            raise RuntimeError(
                f"音素フレーム同期不一致(母音): expected={vow!r}, "
                f"actual={non_pau[pi] if pi < len(non_pau) else 'EOF'}"
            )
        vow_span = (non_pau[pi][0], non_pau[pi][1], vow)
        pi += 1
        mora_start = cons_span[0] if cons_span is not None else vow_span[0]
        mora_end = vow_span[1]
        mapped.append(
            {
                **item,
                "cons_span": cons_span,
                "vow_span": vow_span,
                "start": mora_start,
                "end": mora_end,
            }
        )
    if pi != len(non_pau):
        raise RuntimeError(f"未消費音素が残存しました: {pi} vs {len(non_pau)}")
    return mapped


def refine_competitive_frame_query(
    fq: dict[str, Any],
    plan: list[dict[str, Any]],
    high_midi: float,
    clip_id: str,
) -> tuple[dict[str, Any], float, float]:
    """
    93.75fps の f0・volume を音素フレーム厳密同期で精密整形する:
    - 全フレーム連続 F0 維持（歌頭 -2.8半音 / 連結句頭 -1.6半音 → 1本の一定高音一直線）
    - 歌謡ビブラート完全除去＋超低速非周期揺らぎ（±0.09半音）＋短モーラ微細プロソディ温存
    - ボリューム整形は母音フレームのみに限定し、子音閉鎖フレーム（ts/k/t/z等）を完全保護
    - 末尾母音はボコーダのスイートスポットを維持し、最終にんじん型減衰＋息圧LPFは PCM 側で実行
    """
    orig_f0 = [float(x) for x in fq["f0"]]
    vol = [float(x) for x in fq["volume"]]
    n_frames = len(orig_f0)

    high_hz = midi_to_hz(high_midi)
    song_head_hz = midi_to_hz(high_midi - COMPETITIVE_SONG_HEAD_DROP_ST)
    link_head_hz = midi_to_hz(high_midi - COMPETITIVE_LINK_HEAD_DROP_ST)

    mapped = map_exact_phoneme_spans(fq, plan)
    new_f0 = [high_hz] * n_frames
    if mapped:
        first_hz = song_head_hz if mapped[0]["pitch_kind"] == "song_head" else high_hz
        for i in range(0, int(mapped[0]["start"])):
            new_f0[i] = first_hz

    phase_seed = (sum(ord(c) for c in clip_id) * 0.73) % (2.0 * math.pi)

    for idx_m, mp in enumerate(mapped):
        vs, ve, _ = mp["vow_span"]
        cs = mp["cons_span"]
        role = str(mp["role"])
        pk = str(mp["pitch_kind"])
        vspan = max(1, ve - vs)

        v_voiced = [orig_f0[i] for i in range(vs, ve) if orig_f0[i] > 1.0]
        med_orig = sorted(v_voiced)[len(v_voiced) // 2] if v_voiced else 0.0
        is_short = (vspan / VOICEVOX_SING_FPS) < 0.35

        prev_was_low = (
            idx_m > 0
            and mapped[idx_m - 1]["pitch_kind"] != "high"
            and mapped[idx_m - 1]["ku_idx"] == mp["ku_idx"]
        )
        prev_low_hz = (
            song_head_hz
            if (idx_m > 0 and mapped[idx_m - 1]["pitch_kind"] == "song_head")
            else link_head_hz
        )

        def target_hz_at(frame_i: int) -> float:
            t_sec = frame_i / VOICEVOX_SING_FPS
            drift_st = (
                0.055 * math.sin(2.0 * math.pi * 0.75 * t_sec + phase_seed)
                + 0.035 * math.sin(2.0 * math.pi * 1.31 * t_sec + phase_seed * 1.7)
            )
            drift_mul = 2.0 ** (drift_st / 12.0)

            if pk != "high":
                low_base = song_head_hz if pk == "song_head" else link_head_hz
                glide_sec = 0.040 if mp["next_is_stretch"] else 0.048
                glide_f = min(max(3, int(round(glide_sec * VOICEVOX_SING_FPS))), max(1, vspan // 2))
                glide_start = ve - glide_f
                if frame_i < glide_start:
                    u = (frame_i - vs) / max(1.0, float(glide_start - vs))
                    base = low_base * (2.0 ** ((-0.15 + 0.25 * u) / 12.0))
                else:
                    u = (frame_i - glide_start) / max(1.0, float(ve - glide_start))
                    ease = 0.5 - 0.5 * math.cos(math.pi * u)
                    end_hz = low_base * ((high_hz / low_base) ** 0.82)
                    base = low_base * ((end_hz / low_base) ** ease)
                return base * drift_mul

            base = high_hz
            if prev_was_low:
                entry_f = min(max(2, int(round(0.028 * VOICEVOX_SING_FPS))), max(1, vspan // 3))
                if frame_i < vs + entry_f:
                    u = (frame_i - vs) / float(entry_f)
                    ease = 0.5 - 0.5 * math.cos(math.pi * u)
                    start_hz = prev_low_hz * ((high_hz / prev_low_hz) ** 0.82)
                    base = start_hz * ((high_hz / start_hz) ** ease)

            if is_short and med_orig > 1.0 and orig_f0[frame_i] > 1.0:
                dev_st = 12.0 * math.log2(orig_f0[frame_i] / med_orig)
                dev_st = max(-0.14, min(0.14, dev_st * 0.28))
                base *= 2.0 ** (dev_st / 12.0)

            if role in ("shimo_yoin", "shimo_yoin_n", "kami_tail", "kami_tail_n"):
                rel_start = vs + int(vspan * 0.72)
                if frame_i >= rel_start:
                    u = (frame_i - rel_start) / max(1.0, float(ve - rel_start))
                    base *= 2.0 ** ((-0.11 * (u ** 1.5)) / 12.0)

            return base * drift_mul

        if cs is not None:
            c_s, c_e, _ = cs
            if pk != "high" and idx_m > 0:
                c_target = song_head_hz if pk == "song_head" else link_head_hz
                for i in range(c_s, c_e):
                    u = (i - c_s) / max(1.0, float(c_e - c_s))
                    new_f0[i] = high_hz * ((c_target / high_hz) ** u)
            else:
                c_hz = target_hz_at(vs)
                for i in range(c_s, c_e):
                    new_f0[i] = c_hz

        for i in range(vs, ve):
            new_f0[i] = target_hz_at(i)

        # 裸母音句境界の pau 区間は必ず無声 (f0=0.0, vol=0.0) を維持する
        # （有声F0を上書きすると frame_synthesis が偽子音 g/k/h/d を捏造するため）
        if idx_m > 0 and int(mp["start"]) > int(mapped[idx_m - 1]["end"]):
            gap_s = int(mapped[idx_m - 1]["end"])
            gap_e = int(mp["start"])
            for i in range(gap_s, gap_e):
                new_f0[i] = 0.0
                vol[i] = 0.0

    if mapped:
        last_hz = new_f0[int(mapped[-1]["end"]) - 1]
        for i in range(int(mapped[-1]["end"]), n_frames):
            new_f0[i] = last_hz

    # 母音フレーム限定のボリューム整形（子音閉鎖フレームは一切上書きしない）
    tail_vow_s = 0
    tail_vow_e = n_frames
    for mp in mapped:
        vs, ve, _ = mp["vow_span"]
        vspan = ve - vs
        role = str(mp["role"])
        if vspan <= 4:
            continue

        if role in ("ku1_long", "ku2_short", "ku2_long", "ku3_pre", "ku4_mid", "ku4_long", "ku5_pre"):
            mid_s = vs + int(vspan * 0.16)
            mid_e = ve - min(4, int(vspan * 0.12))
            if mid_e > mid_s + 2:
                vals = [vol[i] for i in range(mid_s, mid_e) if vol[i] > 0.005]
                if vals:
                    ref_v = sorted(vals)[len(vals) // 2]
                    for i in range(mid_s, mid_e):
                        vol[i] = 0.15 * vol[i] + 0.85 * ref_v
            roll = min(3, max(2, vspan // 10))
            for k in range(roll):
                idx_f = ve - roll + k
                t = (k + 1) / float(roll + 1)
                vol[idx_f] *= 1.0 - 0.35 * t
        elif role in ("kami_tail", "kami_tail_n"):
            tail_vow_s, tail_vow_e = vs, ve
            hold_end = vs + int(vspan * 0.25)
            vals = [vol[i] for i in range(vs + 2, min(ve, hold_end + 6)) if vol[i] > 0.005]
            ref_v = sorted(vals)[len(vals) // 2] if vals else 0.08
            for i in range(vs + 2, ve):
                if i < hold_end:
                    vol[i] = 0.20 * vol[i] + 0.80 * ref_v
                else:
                    t = (i - hold_end) / max(1.0, float(ve - hold_end - 1))
                    vol[i] = ref_v * (1.0 - 0.40 * t)
        elif role in ("shimo_yoin", "shimo_yoin_n"):
            tail_vow_s, tail_vow_e = vs, ve
            onset_end = vs + min(12, int(vspan * 0.06))
            vals = [vol[i] for i in range(vs + 2, min(ve, onset_end + 10)) if vol[i] > 0.005]
            ref_v = sorted(vals)[len(vals) // 2] if vals else 0.08
            for i in range(onset_end, ve):
                t = (i - onset_end) / max(1.0, float(ve - onset_end - 1))
                vol[i] = ref_v * (1.0 - 0.48 * t)

        cs = mp["cons_span"]
        if cs is not None and cs[2] in ("z", "j"):
            c_s, c_e, _ = cs
            c_mean = sum(vol[c_s:c_e]) / max(1, c_e - c_s)
            if 0.003 < c_mean < 0.030:
                for i in range(c_s, c_e):
                    vol[i] = min(0.038, vol[i] * 1.45)

    refined = dict(fq)
    refined["f0"] = new_f0
    refined["volume"] = vol
    refined["volumeScale"] = DEFAULT_VOLUME_SCALE
    refined["outputSamplingRate"] = OUTPUT_SAMPLING_RATE
    refined["outputStereo"] = False
    return refined, tail_vow_s / VOICEVOX_SING_FPS, tail_vow_e / VOICEVOX_SING_FPS


def apply_pcm_carrot_with_breath_lpf(
    wav_bytes: bytes,
    tail_start_sec: float,
    tail_end_sec: float,
    is_shimo: bool,
) -> bytes:
    """24kHz PCM 領域でにんじん型フェードアウト＋息圧減衰2次LPFを適用する。"""
    with tempfile.TemporaryDirectory() as td:
        in_wav = Path(td) / "raw.wav"
        out_wav = Path(td) / "shaped.wav"
        in_wav.write_bytes(wav_bytes)
        with wave.open(str(in_wav), "rb") as wf:
            sr = wf.getframerate()
            sampwidth = wf.getsampwidth()
            nch = wf.getnchannels()
            if sampwidth != 2 or nch != 1:
                raise RuntimeError(f"想定外WAV形式: sampwidth={sampwidth}, channels={nch}")
            raw = wf.readframes(wf.getnframes())

        arr = array.array("h")
        arr.frombytes(raw)
        samples = [x / 32768.0 for x in arr]
        n = len(samples)
        s_idx = max(0, min(n, int(round(tail_start_sec * sr))))
        e_idx = max(s_idx + 1, min(n, int(round(tail_end_sec * sr))))

        if is_shimo:
            onset = min(e_idx - 1, s_idx + int(round(0.14 * sr)))
            exp_pow = 1.32
            fc_start = 9500.0
            fc_end = 2000.0
        else:
            onset = min(e_idx - 1, s_idx + int(round((tail_end_sec - tail_start_sec) * 0.24 * sr)))
            exp_pow = 1.25
            fc_start = 10000.0
            fc_end = 2600.0

        span = max(1, e_idx - onset)
        y1 = samples[onset - 1] if onset > 0 else 0.0
        y2 = y1
        two_pi_over_sr = 2.0 * math.pi / float(sr)

        for i in range(onset, n):
            if i < e_idx:
                t = (i - onset) / float(span)
                fc = fc_start * ((fc_end / fc_start) ** (t ** 1.1))
                alpha = 1.0 - math.exp(-two_pi_over_sr * fc)
                x = samples[i]
                y1 += alpha * (x - y1)
                y2 += alpha * (y1 - y2)
                wet = min(1.0, t / 0.15)
                filtered = x * (1.0 - wet) + y2 * wet
                gain = ((1.0 - t) ** exp_pow) * (0.5 + 0.5 * math.cos(math.pi * 0.5 * (t ** 2)))
                samples[i] = filtered * gain
            else:
                samples[i] = 0.0

        out_arr = array.array("h", (max(-32768, min(32767, int(round(s * 32767.0)))) for s in samples))
        with wave.open(str(out_wav), "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            wf.writeframes(out_arr.tobytes())
        return out_wav.read_bytes()


def build_competitive_query(
    client: VoicevoxClient,
    spec: ClipSpec,
    high_midi: float,
    teacher_speaker_id: int,
    clip_override: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], dict[str, Any], float, float]:
    """競技リズム（公式5・3・1・6方式 2音一直線朗詠）用 FrameAudioQuery と監査情報を構築する。"""
    score, plan, expected_moras, sing_moras, pause_secs, eff_high_midi = build_competitive_score(
        spec, high_midi, clip_override=clip_override
    )
    clip_status, clip_diffs = compare_moras(expected_moras, sing_moras)
    if clip_status == "mismatch":
        raise RuntimeError(
            f"[competitive:{spec.clip_id}] 歌唱モーラ検証失敗: "
            f"expected={''.join(expected_moras)!r}, actual={''.join(sing_moras)!r}, diffs={clip_diffs}"
        )

    fq = client.sing_frame_audio_query(score, teacher_speaker_id)

    actual_phonemes = [
        str(p["phoneme"]) for p in fq.get("phonemes", []) if str(p.get("phoneme", "")) != "pau"
    ]
    expected_phonemes = expected_phonemes_for_moras(sing_moras)
    if actual_phonemes != expected_phonemes:
        raise RuntimeError(
            f"[competitive:{spec.clip_id}] 音素列不一致: "
            f"expected={expected_phonemes}, actual={actual_phonemes}"
        )

    fq, tail_start_sec, tail_end_sec = refine_competitive_frame_query(
        fq, plan, eff_high_midi, spec.clip_id
    )

    ku_statuses: list[str] = []
    strategies: list[str] = []
    for tts_ku in spec.tts_reading:
        ku_exp = hiragana_to_expected_moras(tts_ku)
        ku_sing = hiragana_to_expected_moras(apply_competitive_long_o(spec.clip_id, tts_ku))
        ku_st, _ = compare_moras(ku_exp, ku_sing)
        ku_statuses.append(ku_st)
        strategies.append(
            "sing_humming_phonetic_long_o" if ku_st == "phonetic_long_o" else "sing_humming_direct"
        )

    mora_info = {
        "source_strategies_per_ku": strategies,
        "ku_match_statuses": ku_statuses,
        "expected_katakana": "".join(expected_moras),
        "actual_moras": "".join(sing_moras),
        "mora_count": len(sing_moras),
        "mora_match_status": clip_status,
        "mora_diffs": clip_diffs,
        "phoneme_count": len(actual_phonemes),
        "high_midi": eff_high_midi,
        "pause_mora_lengths_query_sec": pause_secs,
        "pause_mora_lengths_effective_sec": pause_secs,
        "pre_phoneme_effective_sec": COMPETITIVE_LEAD_SILENCE_SEC,
        "post_phoneme_effective_sec": COMPETITIVE_TAIL_SILENCE_SEC,
    }
    return fq, mora_info, tail_start_sec, tail_end_sec


def compute_active_speech_gain_db(wav_path: Path) -> tuple[float, float]:
    """
    16-bit PCM WAV から無音区間（<-40 dBFS）を除いた発話区間 RMS を厳密算出し、
    全1212クリップ（3話者・2スタイル・上下句の長さ差に関わらず）で均一な体感音量になる線形ゲイン(dB)とWAV尺を返す。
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
            f"aresample={OPUS_SAMPLE_RATE},"
            f"alimiter=limit={LIMITER_CEILING_LINEAR}:attack=3:release=50:level=false,"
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


def inspect_ogg_file(
    ogg_path: Path,
    style: str = "polite",
    part: str = "kami",
) -> dict[str, Any]:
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
    if style == "competitive":
        min_dur = COMPETITIVE_MIN_DURATION_SHIMO_SEC if part == "shimo" else COMPETITIVE_MIN_DURATION_KAMI_SEC
        max_dur = COMPETITIVE_MAX_DURATION_SHIMO_SEC if part == "shimo" else COMPETITIVE_MAX_DURATION_KAMI_SEC
        max_lead = COMPETITIVE_MAX_LEADING_SILENCE_SEC
    else:
        min_dur = MIN_DURATION_SEC
        max_dur = MAX_DURATION_SEC
        max_lead = 0.50

    duration_ok = min_dur <= duration_sec <= max_dur
    volume_ok = MIN_MEAN_DB <= mean_db <= MAX_MEAN_DB
    codec_ok = (
        format_name == "ogg"
        and codec == "opus"
        and channels == 1
        and sample_rate == OPUS_SAMPLE_RATE
    )
    leading_ok = leading_silence_sec <= max_lead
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


def check_sec_per_mora_ok(spm: float, style: str, part: str) -> bool:
    if style == "competitive":
        if part == "shimo":
            return COMPETITIVE_MIN_SEC_PER_MORA_SHIMO <= spm <= COMPETITIVE_MAX_SEC_PER_MORA_SHIMO
        return COMPETITIVE_MIN_SEC_PER_MORA_KAMI <= spm <= COMPETITIVE_MAX_SEC_PER_MORA_KAMI
    return MIN_SEC_PER_MORA_SPEECH <= spm <= MAX_SEC_PER_MORA_SPEECH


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
                "style": r.get("style", "polite"),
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
        f"{r.get('style', 'polite')}/{r['voice']}/{r['clip_id']}"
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
            "style": r.get("style", "polite"),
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
    teacher_credit: str | None = None,
) -> tuple[dict[str, Any], dict[str, Any], bool]:
    voices_present = [v for v in VOICE_ORDER if any(r["voice"] == v for r in all_records)]
    styles_present = [st for st in STYLE_ORDER if any(r.get("style", "polite") == st for r in all_records)]
    voice_summaries: dict[str, Any] = {}
    style_summaries: dict[str, Any] = {}
    outliers_by_voice: dict[str, Any] = {}
    outliers_by_bank: dict[str, Any] = {}

    total_mora = compute_mora_audit(all_records)
    all_passed = total_mora["unexpected_mismatches"] == 0
    has_audio = not dry_run and all("audio" in r for r in all_records)

    for v in voices_present:
        vrecs = [r for r in all_records if r["voice"] == v]
        vm = voice_meta_map[v]
        vs: dict[str, Any] = {
            "voice_id": v,
            "speaker_id": vm["speaker_id"],
            "singer_id": vm.get("singer_id", VOICE_PROFILES[v]["singer_id"]),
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

    for st in styles_present:
        strecs = [r for r in all_records if r.get("style", "polite") == st]
        ss: dict[str, Any] = {
            "style": st,
            "clip_count": len(strecs),
            "mora_audit": compute_mora_audit(strecs),
            "by_voice": {},
        }
        if has_audio:
            sa = compute_audio_audit(strecs)
            ss["audio_audit"] = sa
            all_passed = all_passed and len(sa["failed_audio_clips"]) == 0
        for v in voices_present:
            brecs = [r for r in strecs if r["voice"] == v]
            if not brecs:
                continue
            bank_key = subdir_for_voice_style(v, st)
            bs: dict[str, Any] = {
                "bank_dir": bank_key,
                "clip_count": len(brecs),
                "mora_audit": compute_mora_audit(brecs),
            }
            if has_audio:
                ba = compute_audio_audit(brecs)
                bs["audio_audit"] = ba
                outliers_by_bank[bank_key] = compute_outliers(brecs)
                all_passed = all_passed and len(ba["failed_audio_clips"]) == 0
            ss["by_voice"][v] = bs
        style_summaries[st] = ss

    credit_parts = [voice_meta_map[v]["credit_text"] for v in voices_present]
    if "competitive" in styles_present:
        tc = teacher_credit or COMPETITIVE_TEACHER_CREDIT
        if tc not in credit_parts:
            credit_parts.append(tc)
    combined_credit = " / ".join(credit_parts)

    summary: dict[str, Any] = {
        "generated_at_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "voicevox_version": vv_version,
        "mime_type": MIME_TYPE,
        "dry_run": dry_run,
        "voice_count": len(voices_present),
        "style_count": len(styles_present),
        "styles": styles_present,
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
        "competitive_prosody_params": {
            "method": "official_5316_2tone_straight_lpf_v2",
            "teacher_speaker_id": COMPETITIVE_TEACHER_SPEAKER_ID,
            "teacher_credit": COMPETITIVE_TEACHER_CREDIT,
            "sing_fps": VOICEVOX_SING_FPS,
            "high_midi_by_voice": {
                v: float(VOICE_PROFILES[v]["competitive_high_midi"]) for v in VOICE_ORDER
            },
            "song_head_drop_st": COMPETITIVE_SONG_HEAD_DROP_ST,
            "link_head_drop_st": COMPETITIVE_LINK_HEAD_DROP_ST,
            "kami_normal_mora_sec": COMPETITIVE_KAMI_NORMAL_MORA_SEC,
            "shimo_normal_mora_sec": COMPETITIVE_SHIMO_NORMAL_MORA_SEC,
            "ku1_long_sec": COMPETITIVE_KU1_LONG_SEC,
            "ku2_short_sec": COMPETITIVE_KU2_SHORT_SEC,
            "ku2_oyama_long_sec": COMPETITIVE_KU2_OYAMA_LONG_SEC,
            "ku3_pre_short_sec": COMPETITIVE_KU3_PRE_SHORT_SEC,
            "ku3_tail_sec": COMPETITIVE_KU3_TAIL_SEC,
            "ku4_mid_short_sec": COMPETITIVE_KU4_MID_SHORT_SEC,
            "ku4_long_sec": COMPETITIVE_KU4_LONG_SEC,
            "ku5_pre_short_sec": COMPETITIVE_KU5_PRE_SHORT_SEC,
            "shimo_yoin_sec": COMPETITIVE_SHIMO_YOIN_SEC,
            "oyama_poem_count": len(OYAMA_POEM_IDS),
            "ku3_last2_count": len(KU3_STRETCH_BEFORE_LAST2_ALL_IDS),
            "ku5_last3_count": len(KU5_STRETCH_BEFORE_LAST3_IDS),
            "ku4_mid_table_count": len(KU4_MID_STRETCH_MORA_IDX),
            "opus_bitrate": cfg.opus_bitrate,
            "opus_sample_rate": OPUS_SAMPLE_RATE,
        },
        "voices": voice_summaries,
        "by_style": style_summaries,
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
            "by_bank": outliers_by_bank,
        }

    summary["all_checks_passed"] = all_passed
    return summary, outliers, all_passed


def resolve_engine_executable(raw_pattern: str) -> str:
    """環境変数・ワイルドカードを含む run.exe パス指定を実行ファイルパスへ解決する。"""
    expanded = os.path.expandvars(raw_pattern)
    if os.path.isfile(expanded):
        return expanded
    matches = sorted(glob.glob(expanded))
    for cand in matches:
        if os.path.isfile(cand):
            return cand
    raise RuntimeError("指定された --launch-engine パターンに一致する run.exe が見つかりませんでした")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="五色百人一首 詠み人（四国めたん＋ずんだもん＋波音リツ × 丁寧/競技 計1212クリップ）VOICEVOX 音声ベイク＆全数監査"
    )
    parser.add_argument("--url", default="http://127.0.0.1:50021", help="VOICEVOX Engine URL")
    parser.add_argument(
        "--launch-engine",
        default=None,
        help="一時起動する VOICEVOX run.exe のパスまたはワイルドカード（終了時に自動停止）",
    )
    parser.add_argument(
        "--style",
        default="all",
        help="対象スタイル（polite | competitive | all、既定: all）",
    )
    parser.add_argument(
        "--voices",
        default="metan,zundamon,ritsu",
        help="対象話者（カンマ区切り: metan,zundamon,ritsu / metan / zundamon / ritsu）",
    )
    parser.add_argument(
        "--speaker-id",
        type=int,
        default=None,
        help="単一話者実行時に VOICEVOX トーク話者スタイルIDを上書き指定",
    )
    parser.add_argument("--speed-scale", type=float, default=DEFAULT_SPEED_SCALE, help="丁寧読み 話速ベース倍率")
    parser.add_argument("--pitch-scale", type=float, default=DEFAULT_PITCH_SCALE, help="丁寧読み 音高オフセット")
    parser.add_argument(
        "--intonation-scale", type=float, default=DEFAULT_INTONATION_SCALE, help="丁寧読み 抑揚スケール"
    )
    parser.add_argument(
        "--pause-kami", type=float, default=DEFAULT_PAUSE_MORA_KAMI_QUERY_SEC, help="丁寧読み 上の句 句間 pause_mora 秒数"
    )
    parser.add_argument(
        "--pause-shimo", type=float, default=DEFAULT_PAUSE_MORA_SHIMO_QUERY_SEC, help="丁寧読み 下の句 句間 pause_mora 秒数"
    )
    parser.add_argument(
        "--post-kami", type=float, default=DEFAULT_POST_PHONEME_LENGTH_KAMI, help="丁寧読み 上の句 末尾余韻秒数"
    )
    parser.add_argument(
        "--post-shimo", type=float, default=DEFAULT_POST_PHONEME_LENGTH_SHIMO, help="丁寧読み 下の句 末尾余韻秒数"
    )
    parser.add_argument("--bitrate", default=DEFAULT_OPUS_BITRATE, help="Opus ビットレート (例: 32k, 40k, 48k)")
    parser.add_argument("--overrides", default=None, help="特定クリップの読み/韻律個別上書き JSON パス")
    parser.add_argument("--out-dir", default=str(AUDIO_OUT_ROOT), help="音声出力ルートディレクトリ")
    parser.add_argument("--audit-out", default=str(AUDIT_JSON_PATH), help="監査 JSON 出力パス")
    parser.add_argument("--dry-run-audit", action="store_true", help="VOICEVOX 発音モーラ/音素検証のみ実行（音声未出力）")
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
    selected_styles = parse_style_arg(args.style)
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
        tasks = [(st, v, s) for st in selected_styles for v in selected_voices for s in specs]
        print(
            f"[verify-only] {len(tasks)} ファイルを検証中 "
            f"(styles={selected_styles}, voices={selected_voices})..."
        )

        def _inspect_triple(triple: tuple[str, str, ClipSpec]) -> tuple[str, str, str, dict[str, Any]]:
            st, v, s = triple
            subdir = subdir_for_voice_style(v, st)
            metrics = inspect_ogg_file(out_root / subdir / s.filename, style=st, part=s.part)
            mora_cnt = sum(len(hiragana_to_expected_moras(ku)) for ku in s.tts_reading)
            if st == "competitive":
                plan_v, _, _ = build_competitive_mora_plan(s)
                bare_sep_cnt = sum(
                    1
                    for item in plan_v
                    if item["is_ku_boundary"] and MORA_PHONEME_MAP[str(item["mora"])][0] is None
                )
                pause_total = bare_sep_cnt * COMPETITIVE_BARE_VOWEL_KU_SEP_SEC
                non_speech = COMPETITIVE_LEAD_SILENCE_SEC + COMPETITIVE_TAIL_SILENCE_SEC + pause_total
            else:
                pause_cnt = 2 if s.part == "kami" else 1
                pause_sec = cfg.pause_kami_query_sec if s.part == "kami" else cfg.pause_shimo_query_sec
                post_sec = cfg.post_phoneme_kami if s.part == "kami" else cfg.post_phoneme_shimo
                non_speech = (cfg.pre_phoneme_length + post_sec + pause_cnt * pause_sec) / cfg.speed_scale
            speech_dur = max(0.1, float(metrics["duration_sec"]) - non_speech)
            spm = round(speech_dur / mora_cnt, 4)
            spm_ok = check_sec_per_mora_ok(spm, st, s.part)
            metrics["sec_per_mora_speech"] = spm
            metrics["sec_per_mora_ok"] = spm_ok
            metrics["all_audio_checks_passed"] = bool(metrics["all_audio_checks_passed"] and spm_ok)
            return st, subdir, s.clip_id, metrics

        with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as ex:
            results = list(ex.map(_inspect_triple, tasks))
        failed = [(f"{sub}/{cid}", r) for _, sub, cid, r in results if not r["all_audio_checks_passed"]]
        total_bytes = sum(r["bytes"] for _, _, _, r in results)
        durs = [r["duration_sec"] for _, _, _, r in results]
        spms = [r["sec_per_mora_speech"] for _, _, _, r in results]
        means = [r["mean_volume_db"] for _, _, _, r in results]
        maxes = [r["max_volume_db"] for _, _, _, r in results]
        print(
            f"[verify-only] 完了: {len(results)} files, total={total_bytes / (1024 * 1024):.3f} MiB, "
            f"duration={min(durs):.2f}s..{max(durs):.2f}s, "
            f"sec/mora={min(spms):.4f}..{max(spms):.4f}, "
            f"mean_vol={min(means):.1f}..{max(means):.1f}dB, max_peak={max(maxes):.1f}dB, "
            f"failed={len(failed)}"
        )
        for st in selected_styles:
            st_res = [r for s_key, _, _, r in results if s_key == st]
            if not st_res:
                continue
            sb = sum(r["bytes"] for r in st_res)
            sd = [r["duration_sec"] for r in st_res]
            sm = [r["mean_volume_db"] for r in st_res]
            sx = [r["max_volume_db"] for r in st_res]
            print(
                f"  [{st}] {len(st_res)} files, {sb / (1024 * 1024):.3f} MiB, "
                f"dur={min(sd):.2f}s..{max(sd):.2f}s, mean={min(sm):.1f}..{max(sm):.1f}dB, peak={max(sx):.1f}dB"
            )
        if failed:
            for key, r in failed[:15]:
                print("  FAILED:", key, r)
            return 1
        return 0

    engine_proc: subprocess.Popen[bytes] | None = None
    try:
        if args.launch_engine:
            engine_exe = resolve_engine_executable(args.launch_engine)
            parsed = urllib.parse.urlparse(args.url)
            host = parsed.hostname or "127.0.0.1"
            port = str(parsed.port or 50021)
            print(f"[engine] VOICEVOX エンジンを起動中 ({host}:{port})...")
            engine_proc = subprocess.Popen(
                [engine_exe, "--host", host, "--port", port, "--output_log_utf8"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            wait_for_voicevox(args.url, timeout_sec=60.0)
        else:
            wait_for_voicevox(args.url, timeout_sec=10.0)

        client = VoicevoxClient(args.url)
        vv_version = ""
        voice_meta_map: dict[str, dict[str, Any]] = {}
        teacher_credit: str | None = None

        if "competitive" in selected_styles:
            vv_version, t_name, t_style, teacher_credit = client.resolve_singer(
                COMPETITIVE_TEACHER_SPEAKER_ID
            )
            if t_name != COMPETITIVE_TEACHER_EXPECTED_NAME or t_style != COMPETITIVE_TEACHER_EXPECTED_STYLE:
                raise RuntimeError(
                    f"競技リズム教師モデル不一致: expected=({COMPETITIVE_TEACHER_EXPECTED_NAME}, "
                    f"{COMPETITIVE_TEACHER_EXPECTED_STYLE}), actual=({t_name}, {t_style})"
                )
            print(
                f"[voicevox] v{vv_version} | 競技リズム教師: {t_name} ({t_style}, id={COMPETITIVE_TEACHER_SPEAKER_ID}) "
                f"| {teacher_credit}"
            )

        for v in selected_voices:
            prof = VOICE_PROFILES[v]
            sid = args.speaker_id if args.speaker_id is not None else int(prof["speaker_id"])
            singer_id = int(prof["singer_id"])
            vv_version, sname, style_name, credit = client.resolve_speaker(sid)
            if args.speaker_id is None and (
                sname != prof["expected_speaker_name"] or style_name != prof["expected_style_name"]
            ):
                raise RuntimeError(
                    f"話者不一致 ({v}): expected=({prof['expected_speaker_name']}, {prof['expected_style_name']}), "
                    f"actual=({sname}, {style_name})"
                )
            if "competitive" in selected_styles:
                _, sg_name, sg_style, _ = client.resolve_singer(singer_id)
                if sg_name != prof["expected_speaker_name"] or sg_style != prof["expected_style_name"]:
                    raise RuntimeError(
                        f"歌唱/ハミング話者不一致 ({v}): expected=({prof['expected_speaker_name']}, "
                        f"{prof['expected_style_name']}), actual=({sg_name}, {sg_style})"
                    )
            voice_meta_map[v] = {
                "voice_id": v,
                "speaker_id": sid,
                "singer_id": singer_id,
                "speaker_name": sname,
                "style_name": style_name,
                "credit_text": credit,
            }
            print(
                f"[voicevox] v{vv_version} | voice={v} | 話者: {sname} ({style_name}, "
                f"talk={sid}, sing={singer_id}) | {credit} | styles={selected_styles} | bitrate={cfg.opus_bitrate}"
            )

        t0 = time.time()
        new_records: list[dict[str, Any]] = []
        encode_futures: list[tuple[int, concurrent.futures.Future[dict[str, Any]]]] = []
        total_jobs = len(selected_styles) * len(selected_voices) * len(specs)
        done_jobs = 0

        with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
            for st in selected_styles:
                for v in selected_voices:
                    sid = int(voice_meta_map[v]["speaker_id"])
                    singer_id = int(voice_meta_map[v]["singer_id"])
                    high_midi = float(VOICE_PROFILES[v]["competitive_high_midi"])
                    template_query = client.audio_query_template(sid) if st == "polite" else None
                    subdir = subdir_for_voice_style(v, st)
                    voice_dir = out_root / subdir

                    for spec in specs:
                        clip_ov = overrides.get(
                            f"{subdir}/{spec.clip_id}",
                            overrides.get(f"{v}/{spec.clip_id}", overrides.get(spec.clip_id)),
                        )
                        tail_start_sec = 0.0
                        tail_end_sec = 0.0
                        if st == "polite":
                            assert template_query is not None
                            query, mora_info = build_clip_query(
                                client, template_query, spec, sid, cfg, clip_override=clip_ov
                            )
                        else:
                            query, mora_info, tail_start_sec, tail_end_sec = build_competitive_query(
                                client,
                                spec,
                                high_midi,
                                COMPETITIVE_TEACHER_SPEAKER_ID,
                                clip_override=clip_ov,
                            )

                        rel_path = f"{subdir}/{spec.filename}"
                        rec: dict[str, Any] = {
                            "style": st,
                            "voice": v,
                            "clip_id": spec.clip_id,
                            "filename": spec.filename,
                            "relative_path": rel_path,
                            "target": (
                                {
                                    "kind": "poem",
                                    "voice": v,
                                    "style": st,
                                    "poemId": spec.poem_id,
                                    "part": spec.part,
                                }
                                if spec.target_kind == "poem"
                                else {"kind": "joka", "voice": v, "style": st, "part": spec.part}
                            ),
                            "color": spec.color,
                            "kanji": list(spec.kanji),
                            "modern_kana": list(spec.modern_kana),
                            "tts_reading": list(spec.tts_reading),
                            **mora_info,
                        }
                        new_records.append(rec)

                        if not args.dry_run_audit:
                            if st == "polite":
                                wav_bytes = client.synthesis(query, sid)
                            else:
                                raw_wav = client.frame_synthesis(query, singer_id)
                                wav_bytes = apply_pcm_carrot_with_breath_lpf(
                                    raw_wav, tail_start_sec, tail_end_sec, spec.part == "shimo"
                                )
                            out_ogg = voice_dir / spec.filename

                            def _encode_and_inspect(
                                wb: bytes, path: Path, br: str, style_arg: str, part_arg: str
                            ) -> dict[str, Any]:
                                encode_wav_to_ogg_opus(wb, path, br)
                                return inspect_ogg_file(path, style=style_arg, part=part_arg)

                            fut = pool.submit(
                                _encode_and_inspect,
                                wav_bytes,
                                out_ogg,
                                cfg.opus_bitrate,
                                st,
                                spec.part,
                            )
                            encode_futures.append((len(new_records) - 1, fut))

                        done_jobs += 1
                        if done_jobs % 25 == 0 or done_jobs == total_jobs:
                            elapsed = time.time() - t0
                            mode = "dry-run" if args.dry_run_audit else "synth"
                            print(f"[{mode}] {done_jobs}/{total_jobs} 完了 ({subdir}/{spec.clip_id}, {elapsed:.1f}s)")

            for rec_idx, fut in encode_futures:
                audio_metrics = fut.result()
                rec = new_records[rec_idx]
                rec_style = str(rec.get("style", "polite"))
                rec_part = str(rec["target"]["part"])
                dur = float(audio_metrics["duration_sec"])
                mora_cnt = int(rec["mora_count"])
                non_speech = (
                    float(rec["pre_phoneme_effective_sec"])
                    + float(rec["post_phoneme_effective_sec"])
                    + sum(float(x) for x in rec["pause_mora_lengths_effective_sec"])
                )
                speech_dur = max(0.1, dur - non_speech)
                spm_speech = round(speech_dur / mora_cnt, 4)
                spm_ok = check_sec_per_mora_ok(spm_speech, rec_style, rec_part)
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

        # 部分再ベイク（--only / 単一 --voices / 単一 --style）時は既存監査 JSON とマージし全1212本整合を維持
        final_records = new_records
        merged_voice_meta = dict(voice_meta_map)
        is_partial = (
            bool(args.only)
            or set(selected_voices) != set(VOICE_ORDER)
            or set(selected_styles) != set(STYLE_ORDER)
        )
        if is_partial and not args.dry_run_audit and audit_out.is_file():
            existing = json.loads(audit_out.read_text(encoding="utf-8"))
            for v, vs in existing.get("summary", {}).get("voices", {}).items():
                if v not in merged_voice_meta:
                    merged_voice_meta[v] = {
                        "voice_id": v,
                        "speaker_id": vs["speaker_id"],
                        "singer_id": vs.get("singer_id", VOICE_PROFILES[v]["singer_id"]),
                        "speaker_name": vs["speaker_name"],
                        "style_name": vs["style_name"],
                        "credit_text": vs["credit_text"],
                    }
            existing_map: dict[tuple[str, str, str], dict[str, Any]] = {}
            for r in existing.get("clips", []):
                if "voice" in r and "clip_id" in r:
                    r_style = str(r.get("style", "polite"))
                    if "style" not in r:
                        r = {**r, "style": r_style}
                        if isinstance(r.get("target"), dict) and "style" not in r["target"]:
                            r["target"] = {**r["target"], "style": r_style}
                    existing_map[(r_style, r["voice"], r["clip_id"])] = r
            for r in new_records:
                existing_map[(str(r.get("style", "polite")), r["voice"], r["clip_id"])] = r
            ordered = [
                existing_map[(st, v, s.clip_id)]
                for st in STYLE_ORDER
                for v in VOICE_ORDER
                for s in all_specs
                if (st, v, s.clip_id) in existing_map
            ]
            if ordered:
                final_records = ordered

        summary, outliers, all_passed = summarize_all(
            final_records,
            merged_voice_meta,
            vv_version,
            cfg,
            args.dry_run_audit,
            teacher_credit=teacher_credit,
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
            try:
                disp_audit = str(audit_out.resolve().relative_to(REPO_ROOT)).replace("\\", "/")
            except ValueError:
                disp_audit = audit_out.name
            print(f"[audit] 書き出し完了: {disp_audit}")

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
