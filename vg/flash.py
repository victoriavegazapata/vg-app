"""FLASH estimates tab (separate from the virtual gages): NOAA/NSSL FLASH HP "maximum streamflow" at one pixel,
corrected by a fixed divisor, with a likely range. Writes site/data/flash.json.

FLASH files are GRIB2 with PNG packing (template 5.41), read here by hand (no eccodes needed):
value = (R + pixel · 2^E) / 10^D, in m³/s, then × 35.3147 → cfs. Same decoder as the FLASH_VG notebook downloads.
All settings live in config.yaml, section "flash".
"""
import concurrent.futures as cf
import gzip
import io
import json
import struct

import numpy as np
import pandas as pd
import requests
from PIL import Image

from vg import fetch
from vg.results import _local, _num, _series, _when

M3S_TO_CFS = 35.3147


def _decode(b, pixels):
    """Values (m³/s) at the given (row, col) pixels of one FLASH GRIB2 message (PNG packing)."""
    i, sec = 16, {}
    while b[i:i + 4] != b"7777":
        n = struct.unpack(">I", b[i:i + 4])[0]
        sec[b[i + 4]] = b[i:i + n]
        i += n
    s5 = sec[5]
    if struct.unpack(">H", s5[9:11])[0] != 41:
        raise ValueError("FLASH file is not PNG-packed (template 5.41)")
    R = struct.unpack(">f", s5[11:15])[0]

    def signed(x):
        v = struct.unpack(">H", x)[0]
        return -(v & 0x7FFF) if v & 0x8000 else v

    E, D = signed(s5[15:17]), signed(s5[17:19])
    im = Image.open(io.BytesIO(sec[7][5:]))
    im.load()
    out = {}
    for name, (r, c) in pixels.items():
        px = im.getpixel((c, r))
        iv = (px[0] << 16) | (px[1] << 8) | px[2] if isinstance(px, tuple) else px
        v = (R + iv * 2.0 ** E) / 10.0 ** D
        out[name] = np.nan if v < -999 else v   # FLASH missing values are large negatives
    return out


def _one(t, fc, pixels):
    prod = fc["product"]
    url = f"{fc['url']}/{prod}/{t:%Y%m%d}/MRMS_{prod}_{t:%Y%m%d-%H%M%S}.grib2.gz"
    try:
        r = requests.get(url, timeout=(20, 60))
        if r.status_code != 200:
            return t, None
        return t, _decode(gzip.decompress(r.content), pixels)
    except Exception:   # one bad file only leaves a gap
        return t, None


def flash_series(times, fc, pixels):
    """FLASH value (cfs) at each pixel, every 10 min. Missing files are gaps."""
    with cf.ThreadPoolExecutor(fc["threads"]) as ex:
        got = dict(ex.map(lambda t: _one(t, fc, pixels), times))
    rows = {t: {k: v * M3S_TO_CFS for k, v in d.items()} for t, d in got.items() if d is not None}
    return pd.DataFrame(rows).T.reindex(times)


def _nwps(site, cfg):
    d = json.loads((cfg["nws_chart"]["nwps_dir"] / f"{site}.json").read_text())
    return {"lid": d["lid"], "name": d["name"],
            "categories": {k: {"stage": v["stage"], "flow": v["flow"]} for k, v in d["flood"]["categories"].items()}}


def build(cfg, now):
    fc = cfg["flash"]
    end = now.floor("10min")
    times = pd.date_range(end - pd.Timedelta(hours=fc["hours_shown"]), end, freq="10min")
    pixels = {name: tuple(p["pixel_row_col"]) for name, p in fc["points"].items()}
    F = flash_series(times, fc, pixels)
    pts = []
    for name, p in fc["points"].items():
        hp = F[name] if name in F else pd.Series(np.nan, index=times)
        k, lo, hi = p["divisor"], p["range_divisors"]["low"], p["range_divisors"]["high"]
        nws = _nwps(p["usgs_site"], cfg)
        minor = nws["categories"]["minor"]["flow"]
        usgs, last_usgs = (pd.Series(dtype=float), None)
        if p.get("usgs_site"):
            try:
                usgs = fetch.usgs_readings(p["usgs_site"], "00060", times[0], times[-1] + pd.Timedelta("10min"), cfg["data_sources"])
                last_usgs = usgs.index.max() if len(usgs) else None
            except Exception:
                usgs = pd.Series(dtype=float)
        ok = hp.dropna()
        last_t = ok.index.max() if len(ok) else None
        latest = {"time": _when(last_t, cfg),
                  "hp_raw": _num(ok.iloc[-1], 0) if len(ok) else None,
                  "corrected": _num(ok.iloc[-1] / k, 0) if len(ok) else None,
                  "range_low": _num(ok.iloc[-1] / lo, 0) if len(ok) else None,
                  "range_high": _num(ok.iloc[-1] / hi, 0) if len(ok) else None}
        # "Possible minor flood" flag: raw HP at or above the NWS minor flood flow in the last N hours
        recent = ok[ok.index > end - pd.Timedelta(hours=fc["flag_window_h"])]
        flag = bool(len(recent) and recent.max() >= minor)
        pts.append({
            "id": name.lower().replace(" ", "-"), "name": name, "description": p["description"],
            "lat_lon": p["lat_lon"], "usgs_site": p.get("usgs_site"), "pixel_row_col": p["pixel_row_col"],
            "pixel_area_km2": p["pixel_area_km2"], "divisor": k, "range_divisors": p["range_divisors"],
            "nws": nws, "latest": latest, "files_found": int(hp.notna().sum()), "files_expected": len(times),
            "possible_minor": flag, "flag_peak_raw": _num(recent.max(), 0) if len(recent) else None,
            "series": {"time": _local(times, cfg), "hp_raw": _series(hp, 0), "corrected": _series(hp / k, 0),
                       "range_low": _series(hp / lo, 0), "range_high": _series(hp / hi, 0)},
            "usgs": {"time": _local(usgs.index, cfg), "q": _series(usgs, 0), "last": _when(last_usgs, cfg)},
        })
    return {"generated": _when(now, cfg), "generated_utc": f"{now:%Y-%m-%dT%H:%MZ}", "local_time": cfg["local_time"]["name"],
            "status_label": fc["status_label"], "method_version": fc["method_version"], "notes": fc["notes"],
            "flag_window_h": fc["flag_window_h"], "hours_shown": fc["hours_shown"], "points": pts}
