"""Check the FLASH reader of the app (vg/flash.py) against the values saved for the thesis
(FLASH_VG/flash_culebrinas_pixels_cfs.csv, downloaded 2026-11 with the notebook's decoder).
Run on Victoria's Mac:  python -m checks.flash_check
"""
import numpy as np
import pandas as pd

from vg import flash, settings

cfg = settings.load()
fc = cfg["flash"]
saved = pd.read_csv(cfg["paths"]["data_dir"] / "FLASH_VG" / "flash_culebrinas_pixels_cfs.csv", index_col=0, parse_dates=True)
times = pd.DatetimeIndex(["2024-05-09 00:00", "2024-05-09 01:00", "2022-09-19 02:00", "2026-04-17 22:00"], tz="UTC")
got = flash.flash_series(times, fc, {"Moca": tuple(fc["points"]["Moca"]["pixel_row_col"])})
for t in times:
    a, b = got.loc[t, "Moca"], saved.loc[t, "hp_moca_cfs"]
    print(f"{t:%Y-%m-%d %H:%M} UTC  app {a:10.1f} cfs   saved {b:10.1f} cfs   {'OK' if np.isclose(a, b, rtol=1e-4) else 'DIFFERENT'}")
