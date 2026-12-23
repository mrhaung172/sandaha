"""生成报牌/叫分语音资源（需 pip install edge-tts 与 ffmpeg）。

用法：python scripts/gen-voice.py
输出：public/audio/voice/*.mp3
"""
import asyncio
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import edge_tts

VOICE = "zh-CN-XiaoxiaoNeural"
RATE = "+10%"
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "audio" / "voice"

SUITS = [("spade", "黑桃"), ("heart", "红桃"), ("club", "梅花"), ("diamond", "方片")]
# 牌面口语读法：J=钩、Q=圈、A=尖，数字直接读中文数字（2 读“二”不读“两”）
SIDE_RANKS = [
    ("5", "五"), ("6", "六"), ("8", "八"), ("9", "九"), ("10", "十"),
    ("J", "钩"), ("Q", "圈"), ("K", "K"), ("A", "尖"), ("2", "二"), ("7", "七"),
]

# 首尾静音裁掉，只留一点点缓冲，播报才跟得上出牌节奏
TRIM = (
    "silenceremove=start_periods=1:start_duration=0.02:start_threshold=-45dB:start_silence=0.03,"
    "areverse,silenceremove=start_periods=1:start_duration=0.02:start_threshold=-45dB:start_silence=0.07,areverse"
)


def build_phrases():
    items = {}
    for key, cn in SUITS:
        for rk, rl in SIDE_RANKS:
            items[f"s_{key}_{rk}"] = f"{cn}{rl}"
    items["s_joker_small"] = "小王"
    items["s_joker_big"] = "大王"
    for rk, rl in SIDE_RANKS:
        items[f"p_{rk}"] = f"一对{rl}"
    items["p_joker_small"] = "一对小王"
    items["p_joker_big"] = "一对大王"
    items["pat_tractor"] = "拖拉机！"
    items["pat_throw"] = "甩牌！"
    items["pat_kill"] = "毙了！"
    items["pat_discard"] = "垫牌！"
    items["pat_combo"] = "组合牌！"
    items["pat_diaozhu"] = "吊主！"
    items["pat_baofu"] = "报副！"
    items["call_big"] = "大！"
    items["phz_chi"] = "吃！"
    items["phz_peng"] = "碰！"
    items["phz_wei"] = "偎！"
    items["phz_ti"] = "提！"
    items["phz_pao"] = "跑！"
    items["phz_hu"] = "胡了！"
    items["bid_pass"] = "不叫"
    for s in range(5, 85, 5):
        items[f"bid_{s}"] = f"{s}分"
    return items


async def synth(key, text, sem):
    async with sem:
        for attempt in range(4):
            raw = None
            try:
                with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tf:
                    raw = tf.name
                await edge_tts.Communicate(text, VOICE, rate=RATE).save(raw)
                out = OUT / f"{key}.mp3"
                subprocess.run(
                    [
                        "ffmpeg", "-y", "-loglevel", "error", "-i", raw, "-af", TRIM,
                        "-codec:a", "libmp3lame", "-b:a", "48k", "-ar", "24000", "-ac", "1", str(out),
                    ],
                    check=True,
                )
                return key
            except Exception as e:
                print(f"retry {key}: {e}", file=sys.stderr)
                await asyncio.sleep(1.2 * (attempt + 1))
            finally:
                if raw and os.path.exists(raw):
                    os.unlink(raw)
        raise RuntimeError(f"failed: {key}")


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    phrases = build_phrases()
    only = set(sys.argv[1:])
    if only:
        phrases = {k: v for k, v in phrases.items() if k in only}
    sem = asyncio.Semaphore(5)
    results = await asyncio.gather(*(synth(k, v, sem) for k, v in phrases.items()))
    print(f"generated {len(results)} clips -> {OUT}")


if __name__ == "__main__":
    asyncio.run(main())
