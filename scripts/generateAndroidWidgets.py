#!/usr/bin/env python3
"""Generate MeloDix's 4 native Android home-screen widgets (AppWidgetProvider).

Styles:
  1. MeloDix Studio (4x2) - Full glass card with glowing cover, waveform, progress & 5 controls
  2. MeloDix Vinilo (4x2) - Asymmetric glass capsule with vinyl disc, circular progress arc & 3 controls
  3. MeloDix Onda   (4x1) - Liquid-glass neon cyan/purple organic capsule with animated floating 3D bubbles
  4. MeloDix Retro  (4x2) - Pixel-art lime retro handheld console with MeloDix M logo, CRT screen,
                            segmented pixel equalizer, D-pad, golden play button & fast-forward button

Also generates realistic PNG previews (pure Python stdlib, zero external dependencies)
for both `android:previewImage` (MIUI/HyperOS & Android <= 11) and `android:previewLayout`
(Android 12+), so every widget is unmistakably recognizable in the launcher widget picker.

Safe to run repeatedly (idempotent). Accepts an optional root path argument
(defaults to "android") so it can be validated locally against a temp directory.
"""

import math
import os
import struct
import sys
import textwrap
import xml.etree.ElementTree as ET
import zlib


def write_file(path: str, content: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(textwrap.dedent(content).lstrip("\n"))


def remove_if_exists(path: str) -> None:
    if os.path.exists(path):
        os.remove(path)


# ---------------------------------------------------------------------------
# Pure Python stdlib PNG encoder & software rasterizer (zero extra deps)
# ---------------------------------------------------------------------------

def save_png(path: str, width: int, height: int, rgba: bytearray) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    stride = width * 4
    raw = bytearray((stride + 1) * height)
    for y in range(height):
        src = y * stride
        dst = y * (stride + 1)
        raw[dst] = 0
        raw[dst + 1:dst + 1 + stride] = rgba[src:src + stride]

    def chunk(ctype: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(ctype + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + ctype + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), 6)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def clamp01(v: float) -> float:
    return 0.0 if v < 0.0 else 1.0 if v > 1.0 else v


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def blend_rgb(c1, c2, t: float):
    u = clamp01(t)
    return (
        int(c1[0] + (c2[0] - c1[0]) * u),
        int(c1[1] + (c2[1] - c1[1]) * u),
        int(c1[2] + (c2[2] - c1[2]) * u),
    )


def sample_stops(stops, t: float):
    u = clamp01(t)
    for i in range(len(stops) - 1):
        t0, c0 = stops[i]
        t1, c1 = stops[i + 1]
        if u <= t1:
            span = (t1 - t0) or 1.0
            return blend_rgb(c0, c1, (u - t0) / span)
    return stops[-1][1]


def blend_px(buf: bytearray, w: int, h: int, x: int, y: int, r: int, g: int, b: int, a: float) -> None:
    if x < 0 or y < 0 or x >= w or y >= h or a <= 0.0:
        return
    if a > 1.0:
        a = 1.0
    idx = (y * w + x) * 4
    da = buf[idx + 3] / 255.0
    out_a = a + da * (1.0 - a)
    if out_a <= 0.0001:
        return
    inv = 1.0 / out_a
    dr, dg, db = buf[idx], buf[idx + 1], buf[idx + 2]
    buf[idx] = int((r * a + dr * da * (1.0 - a)) * inv)
    buf[idx + 1] = int((g * a + dg * da * (1.0 - a)) * inv)
    buf[idx + 2] = int((b * a + db * da * (1.0 - a)) * inv)
    buf[idx + 3] = int(min(255.0, out_a * 255.0))


def fill_rect(buf: bytearray, w: int, h: int, x0: int, y0: int, x1: int, y1: int, color, alpha: float = 1.0) -> None:
    cx0, cy0 = max(0, x0), max(0, y0)
    cx1, cy1 = min(w, x1), min(h, y1)
    r, g, b = color
    for y in range(cy0, cy1):
        for x in range(cx0, cx1):
            blend_px(buf, w, h, x, y, r, g, b, alpha)


def fill_round_rect(
    buf: bytearray, w: int, h: int,
    x0: float, y0: float, x1: float, y1: float, radius: float,
    color_fn, alpha: float = 1.0,
) -> None:
    ix0, iy0 = max(0, int(x0) - 1), max(0, int(y0) - 1)
    ix1, iy1 = min(w, int(x1) + 2), min(h, int(y1) + 2)
    rw = max(1.0, x1 - x0)
    rh = max(1.0, y1 - y0)
    rad = min(radius, rw * 0.5, rh * 0.5)
    for y in range(iy0, iy1):
        cy = min(max(y + 0.5, y0 + rad), y1 - rad)
        dy = (y + 0.5) - cy
        for x in range(ix0, ix1):
            cx = min(max(x + 0.5, x0 + rad), x1 - rad)
            dx = (x + 0.5) - cx
            dist = math.hypot(dx, dy) - rad
            if dist < 1.0:
                cov = clamp01(0.75 - dist)
                if cov > 0.0:
                    r, g, b = color_fn(x, y) if callable(color_fn) else color_fn
                    blend_px(buf, w, h, x, y, r, g, b, cov * alpha)


def stroke_round_rect(
    buf: bytearray, w: int, h: int,
    x0: float, y0: float, x1: float, y1: float, radius: float,
    thickness: float, color_fn, alpha: float = 1.0,
) -> None:
    pad = int(thickness) + 2
    ix0, iy0 = max(0, int(x0) - pad), max(0, int(y0) - pad)
    ix1, iy1 = min(w, int(x1) + pad + 1), min(h, int(y1) + pad + 1)
    rw = max(1.0, x1 - x0)
    rh = max(1.0, y1 - y0)
    rad = min(radius, rw * 0.5, rh * 0.5)
    half_t = thickness * 0.5
    for y in range(iy0, iy1):
        cy = min(max(y + 0.5, y0 + rad), y1 - rad)
        dy = (y + 0.5) - cy
        for x in range(ix0, ix1):
            cx = min(max(x + 0.5, x0 + rad), x1 - rad)
            dx = (x + 0.5) - cx
            d = abs(math.hypot(dx, dy) - rad)
            # Only near the actual border edge
            in_straight_x = (x + 0.5 >= x0 + rad) and (x + 0.5 <= x1 - rad)
            in_straight_y = (y + 0.5 >= y0 + rad) and (y + 0.5 <= y1 - rad)
            if in_straight_x and in_straight_y:
                continue
            if d < half_t + 1.0:
                cov = clamp01((half_t + 0.65 - d))
                if cov > 0.0:
                    r, g, b = color_fn(x, y) if callable(color_fn) else color_fn
                    blend_px(buf, w, h, x, y, r, g, b, cov * alpha)


def fill_circle(buf: bytearray, w: int, h: int, cx: float, cy: float, radius: float, color_fn, alpha: float = 1.0) -> None:
    ix0, iy0 = max(0, int(cx - radius - 2)), max(0, int(cy - radius - 2))
    ix1, iy1 = min(w, int(cx + radius + 3)), min(h, int(cy + radius + 3))
    for y in range(iy0, iy1):
        dy = (y + 0.5) - cy
        for x in range(ix0, ix1):
            dx = (x + 0.5) - cx
            dist = math.hypot(dx, dy) - radius
            if dist < 1.0:
                cov = clamp01(0.75 - dist)
                if cov > 0.0:
                    r, g, b = color_fn(x, y) if callable(color_fn) else color_fn
                    blend_px(buf, w, h, x, y, r, g, b, cov * alpha)


def stroke_circle(
    buf: bytearray, w: int, h: int, cx: float, cy: float,
    radius: float, thickness: float, color_fn, alpha: float = 1.0,
) -> None:
    half_t = thickness * 0.5
    outer = radius + half_t + 2
    ix0, iy0 = max(0, int(cx - outer)), max(0, int(cy - outer))
    ix1, iy1 = min(w, int(cx + outer + 1)), min(h, int(cy + outer + 1))
    for y in range(iy0, iy1):
        dy = (y + 0.5) - cy
        for x in range(ix0, ix1):
            dx = (x + 0.5) - cx
            d = abs(math.hypot(dx, dy) - radius)
            if d < half_t + 1.0:
                cov = clamp01(half_t + 0.65 - d)
                if cov > 0.0:
                    r, g, b = color_fn(x, y) if callable(color_fn) else color_fn
                    blend_px(buf, w, h, x, y, r, g, b, cov * alpha)


def draw_radial_glow(buf: bytearray, w: int, h: int, cx: float, cy: float, radius: float, color, max_alpha: float) -> None:
    ix0, iy0 = max(0, int(cx - radius)), max(0, int(cy - radius))
    ix1, iy1 = min(w, int(cx + radius + 1)), min(h, int(cy + radius + 1))
    r, g, b = color
    inv_r = 1.0 / max(1.0, radius)
    for y in range(iy0, iy1):
        dy = (y + 0.5) - cy
        for x in range(ix0, ix1):
            dx = (x + 0.5) - cx
            t = math.hypot(dx, dy) * inv_r
            if t < 1.0:
                a = ((1.0 - t) ** 2.0) * max_alpha
                blend_px(buf, w, h, x, y, r, g, b, a)


def point_in_poly(px: float, py: float, poly) -> bool:
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > py) != (yj > py)) and (px < (xj - xi) * (py - yi) / ((yj - yi) or 1e-9) + xi):
            inside = not inside
        j = i
    return inside


def fill_poly(buf: bytearray, w: int, h: int, poly, color_fn, alpha: float = 1.0) -> None:
    min_x = max(0, int(min(p[0] for p in poly)) - 1)
    max_x = min(w, int(max(p[0] for p in poly)) + 2)
    min_y = max(0, int(min(p[1] for p in poly)) - 1)
    max_y = min(h, int(max(p[1] for p in poly)) + 2)
    # 2x2 supersampling for crisp edges
    offsets = ((0.25, 0.25), (0.75, 0.25), (0.25, 0.75), (0.75, 0.75))
    for y in range(min_y, max_y):
        for x in range(min_x, max_x):
            hits = 0
            for ox, oy in offsets:
                if point_in_poly(x + ox, y + oy, poly):
                    hits += 1
            if hits:
                r, g, b = color_fn(x, y) if callable(color_fn) else color_fn
                blend_px(buf, w, h, x, y, r, g, b, (hits * 0.25) * alpha)


def draw_segment(buf: bytearray, w: int, h: int, x1: float, y1: float, x2: float, y2: float, thickness: float, color, alpha: float = 1.0) -> None:
    pad = thickness + 2
    ix0, iy0 = max(0, int(min(x1, x2) - pad)), max(0, int(min(y1, y2) - pad))
    ix1, iy1 = min(w, int(max(x1, x2) + pad + 1)), min(h, int(max(y1, y2) + pad + 1))
    dx, dy = x2 - x1, y2 - y1
    l2 = dx * dx + dy * dy
    half_t = thickness * 0.5
    r, g, b = color
    for y in range(iy0, iy1):
        py = y + 0.5
        for x in range(ix0, ix1):
            px = x + 0.5
            if l2 == 0.0:
                d = math.hypot(px - x1, py - y1)
            else:
                t = clamp01(((px - x1) * dx + (py - y1) * dy) / l2)
                d = math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
            if d < half_t + 1.0:
                cov = clamp01(half_t + 0.65 - d)
                blend_px(buf, w, h, x, y, r, g, b, cov * alpha)


# Exact MeloDix metallic "M" polygon from public/icon.svg (viewBox 240x200)
MELODIX_M_BODY = [
    (16, 178), (42, 22), (120, 96), (198, 22), (224, 178),
    (190, 178), (174, 84), (120, 138), (66, 84), (50, 178),
]
MELODIX_M_LEFT = [(42, 22), (66, 84), (50, 178), (16, 178)]
MELODIX_M_RIGHT = [(198, 22), (174, 84), (190, 178), (224, 178)]
MELODIX_M_BEVEL = [(42, 22), (120, 96), (198, 22), (195, 31), (120, 102), (45, 31)]

M_STOPS = [
    (0.0, (255, 255, 255)),
    (0.24, (233, 213, 255)),
    (0.60, (147, 51, 234)),
    (1.0, (76, 29, 149)),
]


def draw_melodix_m(buf: bytearray, w: int, h: int, cx: float, cy: float, m_width: float, with_outline: bool = False) -> None:
    scale = m_width / 208.0
    ox = cx - 120.0 * scale
    oy = cy - 100.0 * scale

    def xform(pts):
        return [(ox + px * scale, oy + py * scale) for px, py in pts]

    body = xform(MELODIX_M_BODY)
    left_f = xform(MELODIX_M_LEFT)
    right_f = xform(MELODIX_M_RIGHT)
    bevel = xform(MELODIX_M_BEVEL)

    if with_outline:
        # Crisp dark pixel outline behind emblem (for Retro chassis contrast)
        min_x = max(0, int(min(p[0] for p in body)) - 4)
        max_x = min(w, int(max(p[0] for p in body)) + 5)
        min_y = max(0, int(min(p[1] for p in body)) - 4)
        max_y = min(h, int(max(p[1] for p in body)) + 5)
        pad = max(2.2, m_width * 0.085)
        for y in range(min_y, max_y):
            for x in range(min_x, max_x):
                hit = False
                for dx, dy in ((-pad, 0), (pad, 0), (0, -pad), (0, pad), (-pad * 0.7, -pad * 0.7), (pad * 0.7, -pad * 0.7), (-pad * 0.7, pad * 0.7), (pad * 0.7, pad * 0.7)):
                    if point_in_poly(x + 0.5 + dx, y + 0.5 + dy, body):
                        hit = True
                        break
                if hit:
                    blend_px(buf, w, h, x, y, 7, 11, 34, 0.96)

    def body_col(x, y):
        vy = clamp01(((y - oy) / scale - 22.0) / 156.0)
        vx = clamp01(((x - ox) / scale - 16.0) / 208.0)
        return sample_stops(M_STOPS, vy * 0.72 + vx * 0.28)

    fill_poly(buf, w, h, body, body_col, 1.0)
    fill_poly(buf, w, h, left_f, (91, 33, 182), 0.38)
    fill_poly(buf, w, h, right_f, (107, 33, 168), 0.30)
    fill_poly(buf, w, h, bevel, (255, 255, 255), 0.72)


# Crisp 5x7 bitmap font for widget picker previews (works everywhere, zero external font deps)
FONT_5X7 = {
    "A": ("01110", "10001", "10001", "11111", "10001", "10001", "10001"),
    "B": ("11110", "10001", "10001", "11110", "10001", "10001", "11110"),
    "C": ("01110", "10001", "10000", "10000", "10000", "10001", "01110"),
    "D": ("11110", "10001", "10001", "10001", "10001", "10001", "11110"),
    "E": ("11111", "10000", "10000", "11110", "10000", "10000", "11111"),
    "F": ("11111", "10000", "10000", "11110", "10000", "10000", "10000"),
    "G": ("01110", "10001", "10000", "10111", "10001", "10001", "01110"),
    "H": ("10001", "10001", "10001", "11111", "10001", "10001", "10001"),
    "I": ("11111", "00100", "00100", "00100", "00100", "00100", "11111"),
    "J": ("00111", "00010", "00010", "00010", "10010", "10010", "01100"),
    "K": ("10001", "10010", "10100", "11000", "10100", "10010", "10001"),
    "L": ("10000", "10000", "10000", "10000", "10000", "10000", "11111"),
    "M": ("10001", "11011", "10101", "10101", "10001", "10001", "10001"),
    "N": ("10001", "11001", "10101", "10011", "10001", "10001", "10001"),
    "O": ("01110", "10001", "10001", "10001", "10001", "10001", "01110"),
    "P": ("11110", "10001", "10001", "11110", "10000", "10000", "10000"),
    "Q": ("01110", "10001", "10001", "10001", "10101", "10010", "01101"),
    "R": ("11110", "10001", "10001", "11110", "10100", "10010", "10001"),
    "S": ("01111", "10000", "10000", "01110", "00001", "00001", "11110"),
    "T": ("11111", "00100", "00100", "00100", "00100", "00100", "00100"),
    "U": ("10001", "10001", "10001", "10001", "10001", "10001", "01110"),
    "V": ("10001", "10001", "10001", "10001", "10001", "01010", "00100"),
    "W": ("10001", "10001", "10001", "10101", "10101", "11011", "10001"),
    "X": ("10001", "10001", "01010", "00100", "01010", "10001", "10001"),
    "Y": ("10001", "10001", "01010", "00100", "00100", "00100", "00100"),
    "Z": ("11111", "00001", "00010", "00100", "01000", "10000", "11111"),
    "a": ("00000", "00000", "01110", "00001", "01111", "10001", "01111"),
    "b": ("10000", "10000", "11110", "10001", "10001", "10001", "11110"),
    "c": ("00000", "00000", "01110", "10001", "10000", "10001", "01110"),
    "d": ("00001", "00001", "01111", "10001", "10001", "10001", "01111"),
    "e": ("00000", "00000", "01110", "10001", "11111", "10000", "01110"),
    "f": ("00110", "01001", "01000", "11100", "01000", "01000", "01000"),
    "g": ("00000", "00000", "01111", "10001", "01111", "00001", "01110"),
    "h": ("10000", "10000", "11110", "10001", "10001", "10001", "10001"),
    "i": ("00100", "00000", "01100", "00100", "00100", "00100", "01110"),
    "j": ("00010", "00000", "00110", "00010", "00010", "10010", "01100"),
    "k": ("10000", "10000", "10010", "10100", "11000", "10100", "10010"),
    "l": ("01100", "00100", "00100", "00100", "00100", "00100", "01110"),
    "m": ("00000", "00000", "11010", "10101", "10101", "10001", "10001"),
    "n": ("00000", "00000", "11110", "10001", "10001", "10001", "10001"),
    "o": ("00000", "00000", "01110", "10001", "10001", "10001", "01110"),
    "p": ("00000", "00000", "11110", "10001", "11110", "10000", "10000"),
    "q": ("00000", "00000", "01111", "10001", "01111", "00001", "00001"),
    "r": ("00000", "00000", "10110", "11001", "10000", "10000", "10000"),
    "s": ("00000", "00000", "01111", "10000", "01110", "00001", "11110"),
    "t": ("01000", "01000", "11110", "01000", "01000", "01001", "00110"),
    "u": ("00000", "00000", "10001", "10001", "10001", "10011", "01101"),
    "v": ("00000", "00000", "10001", "10001", "10001", "01010", "00100"),
    "w": ("00000", "00000", "10001", "10001", "10101", "11011", "10001"),
    "x": ("00000", "00000", "10001", "01010", "00100", "01010", "10001"),
    "y": ("00000", "00000", "10001", "10001", "01111", "00001", "01110"),
    "z": ("00000", "00000", "11111", "00010", "00100", "01000", "11111"),
    "0": ("01110", "10001", "10011", "10101", "11001", "10001", "01110"),
    "1": ("00100", "01100", "00100", "00100", "00100", "00100", "01110"),
    "2": ("01110", "10001", "00001", "00110", "01000", "10000", "11111"),
    "3": ("11110", "00001", "00001", "01110", "00001", "00001", "11110"),
    "4": ("00010", "00110", "01010", "10010", "11111", "00010", "00010"),
    "5": ("11111", "10000", "11110", "00001", "00001", "10001", "01110"),
    "6": ("01110", "10000", "11110", "10001", "10001", "10001", "01110"),
    "7": ("11111", "00001", "00010", "00100", "01000", "01000", "01000"),
    "8": ("01110", "10001", "10001", "01110", "10001", "10001", "01110"),
    "9": ("01110", "10001", "10001", "01111", "00001", "00010", "01100"),
    ":": ("00000", "00100", "00100", "00000", "00100", "00100", "00000"),
    " ": ("00000", "00000", "00000", "00000", "00000", "00000", "00000"),
    "·": ("00000", "00000", "00000", "00100", "00000", "00000", "00000"),
    "-": ("00000", "00000", "00000", "11111", "00000", "00000", "00000"),
}


def draw_text(buf: bytearray, w: int, h: int, x: int, y: int, text: str, scale: int, color, bold: bool = False, smooth: bool = False) -> None:
    cursor_x = x
    advance = 6 * scale
    for ch in text:
        glyph = FONT_5X7.get(ch, FONT_5X7.get(ch.upper(), FONT_5X7[" "]))
        if smooth:
            # Connected rounded-stroke rendering for sleek modern sans-serif look
            stroke = max(1.6, scale * (0.98 if bold else 0.72))
            for gy, row in enumerate(glyph):
                for gx, bit in enumerate(row):
                    if bit != "1":
                        continue
                    cx = cursor_x + gx * scale + scale * 0.5
                    cy = y + gy * scale + scale * 0.5
                    fill_circle(buf, w, h, cx, cy, stroke * 0.52, color, 0.98)
                    if gx + 1 < len(row) and row[gx + 1] == "1":
                        draw_segment(buf, w, h, cx, cy, cx + scale, cy, stroke, color, 0.98)
                    if gy + 1 < len(glyph) and glyph[gy + 1][gx] == "1":
                        draw_segment(buf, w, h, cx, cy, cx, cy + scale, stroke, color, 0.98)
        else:
            for gy, row in enumerate(glyph):
                for gx, bit in enumerate(row):
                    if bit == "1":
                        px = cursor_x + gx * scale
                        py = y + gy * scale
                        fill_rect(buf, w, h, px, py, px + scale + (1 if bold and scale >= 2 else 0), py + scale, color, 1.0)
        cursor_x += advance if ch not in ("i", "l", ":", " ") else int(scale * (4.2 if ch == " " else 4.8))


def draw_icon_play(buf, w, h, cx, cy, r, color):
    poly = [(cx - r * 0.55, cy - r * 0.85), (cx - r * 0.55, cy + r * 0.85), (cx + r * 0.85, cy)]
    fill_poly(buf, w, h, poly, color, 1.0)


def draw_icon_pause(buf, w, h, cx, cy, r, color):
    bw = r * 0.42
    gap = r * 0.28
    fill_round_rect(buf, w, h, cx - gap - bw, cy - r * 0.82, cx - gap, cy + r * 0.82, bw * 0.35, color, 1.0)
    fill_round_rect(buf, w, h, cx + gap, cy - r * 0.82, cx + gap + bw, cy + r * 0.82, bw * 0.35, color, 1.0)


def draw_icon_prev(buf, w, h, cx, cy, r, color):
    fill_round_rect(buf, w, h, cx - r * 0.85, cy - r * 0.72, cx - r * 0.52, cy + r * 0.72, 1.0, color, 1.0)
    fill_poly(buf, w, h, [(cx + r * 0.78, cy - r * 0.74), (cx + r * 0.78, cy + r * 0.74), (cx - r * 0.42, cy)], color, 1.0)


def draw_icon_next(buf, w, h, cx, cy, r, color):
    fill_round_rect(buf, w, h, cx + r * 0.52, cy - r * 0.72, cx + r * 0.85, cy + r * 0.72, 1.0, color, 1.0)
    fill_poly(buf, w, h, [(cx - r * 0.78, cy - r * 0.74), (cx - r * 0.78, cy + r * 0.74), (cx + r * 0.42, cy)], color, 1.0)


def draw_icon_heart(buf, w, h, cx, cy, r, color, filled=False):
    pts = []
    for i in range(28):
        t = i * (2.0 * math.pi / 28.0)
        hx = 16.0 * (math.sin(t) ** 3)
        hy = -(13.0 * math.cos(t) - 5.0 * math.cos(2 * t) - 2.0 * math.cos(3 * t) - math.cos(4 * t))
        pts.append((cx + hx * r / 17.0, cy + hy * r / 17.0))
    if filled:
        fill_poly(buf, w, h, pts, color, 1.0)
    else:
        for i in range(len(pts)):
            a, b = pts[i], pts[(i + 1) % len(pts)]
            draw_segment(buf, w, h, a[0], a[1], b[0], b[1], max(1.6, r * 0.16), color, 0.95)


# ---------------------------------------------------------------------------
# Liquid-glass Wave blob & floating 3D glossy bubbles renderer
# ---------------------------------------------------------------------------

def wave_blob_sdf(px: float, py: float, w: float, h: float) -> float:
    """Smooth organic double-lobe liquid-glass metaball SDF (zero seams, silky circular ends)."""
    cy = h * 0.5
    dy = py - cy
    lx, lr = 108.0, 56.0
    rx, rr = w - 104.0, 52.0
    d_left = math.hypot(px - lx, dy) - lr
    d_right = math.hypot(px - rx, dy) - rr

    # True capsule waist connecting lobe centers (smooth tangent continuity, no seam or crest)
    t = clamp01((px - lx) / max(1.0, rx - lx))
    seg_x = lerp(lx, rx, t)
    d_waist = math.hypot(px - seg_x, dy) - 27.5

    # Polynomial smooth-minimum (smin) for seamless liquid surface tension blending
    def smin(a: float, b: float, k: float) -> float:
        h_s = clamp01(0.5 + 0.5 * (b - a) / k)
        return lerp(b, a, h_s) - k * h_s * (1.0 - h_s)

    return smin(smin(d_left, d_right, 24.0), d_waist, 36.0)


def draw_glossy_bubble(buf: bytearray, w: int, h: int, cx: float, cy: float, radius: float, hue_mix: float, alpha_scale: float = 1.0) -> None:
    """Render a photorealistic dark-core 3D iridescent neon glass bubble."""
    outer = int(radius) + 7
    ix0, iy0 = max(0, int(cx - outer)), max(0, int(cy - outer))
    ix1, iy1 = min(w, int(cx + outer + 1)), min(h, int(cy + outer + 1))

    c_left = blend_rgb((232, 121, 249), (147, 51, 234), hue_mix)   # vivid magenta-violet
    c_right = blend_rgb((34, 211, 238), (56, 189, 248), hue_mix)   # electric cyan-aqua

    for y in range(iy0, iy1):
        dy = (y + 0.5) - cy
        for x in range(ix0, ix1):
            dx = (x + 0.5) - cx
            dist = math.hypot(dx, dy)
            nd = dist / max(0.5, radius)

            if nd > 1.32:
                continue

            # Soft outer neon aura
            if nd > 1.0:
                t_out = clamp01(1.0 - (nd - 1.0) / 0.32)
                rim_t = clamp01(0.5 + (dx * 0.8 + dy * 0.25) / max(1.0, radius))
                rc, gc, bc = blend_rgb(c_left, c_right, rim_t)
                blend_px(buf, w, h, x, y, rc, gc, bc, (t_out ** 2.1) * 0.44 * alpha_scale)
                continue

            # Inside 3D glass sphere: rich deep midnight obsidian core for high contrast on any wallpaper
            ang_mix = clamp01(0.5 + (dx * 0.78 - dy * 0.42) / max(1.0, radius))
            rc, gc, bc = blend_rgb(c_left, c_right, ang_mix)

            core_a = lerp(0.86, 0.70, nd ** 1.4) * alpha_scale
            blend_px(buf, w, h, x, y, 8, 6, 26, core_a)

            # Vivid iridescent fresnel glass rim
            fresnel = nd ** 2.9
            if nd > 0.78:
                edge_aa = clamp01((1.0 - nd) / 0.08) if nd > 0.92 else 1.0
                rim_a = (0.35 + 0.65 * fresnel) * edge_aa * alpha_scale
                blend_px(buf, w, h, x, y, rc, gc, bc, rim_a)
                if nd > 0.88:
                    blend_px(buf, w, h, x, y, min(255, rc + 60), min(255, gc + 60), min(255, bc + 60), 0.72 * edge_aa * alpha_scale)
            else:
                blend_px(buf, w, h, x, y, rc, gc, bc, fresnel * 0.55 * alpha_scale)

            # Bottom-right cyan/magenta internal bounce crescent
            b_dx = (dx - radius * 0.30) / max(1.0, radius * 0.56)
            b_dy = (dy - radius * 0.40) / max(1.0, radius * 0.40)
            bd = math.hypot(b_dx, b_dy)
            if bd < 1.0 and nd > 0.38:
                blend_px(buf, w, h, x, y, rc, gc, bc, ((1.0 - bd) ** 1.6) * 0.58 * alpha_scale)

            # Crisp bright white top-left specular highlight
            h_dx = (dx + radius * 0.34) / max(0.8, radius * 0.30)
            h_dy = (dy + radius * 0.36) / max(0.8, radius * 0.22)
            hd = math.hypot(h_dx, h_dy)
            if hd < 1.0:
                blend_px(buf, w, h, x, y, 255, 255, 255, ((1.0 - hd) ** 1.4) * 0.96 * alpha_scale)

            # Pinpoint secondary reflection
            p_dx = (dx + radius * 0.06) / max(0.6, radius * 0.13)
            p_dy = (dy + radius * 0.58) / max(0.6, radius * 0.11)
            pd = math.hypot(p_dx, p_dy)
            if pd < 1.0:
                blend_px(buf, w, h, x, y, 255, 255, 255, (1.0 - pd) * 0.75 * alpha_scale)


def render_wave_glass_bg(w: int = 560, h: int = 210) -> bytearray:
    """Render a seamless, silky-round liquid-glass double-lobe blob with glowing rim highlights."""
    buf = bytearray(w * h * 4)
    cy = h * 0.5
    max_hh = 62.0

    for y in range(h):
        py = y + 0.5
        dy = py - cy
        for x in range(w):
            px = x + 0.5
            edge_dist = wave_blob_sdf(px, py, w, h)
            if edge_dist > 18.0:
                continue

            t_x = clamp01((px - 42.0) / max(1.0, w - 84.0))
            rim_color = sample_stops([
                (0.0, (240, 96, 255)),
                (0.28, (192, 72, 248)),
                (0.55, (99, 102, 241)),
                (0.80, (34, 211, 238)),
                (1.0, (103, 244, 255)),
            ], t_x)

            # Smooth outer neon aura bloom
            if edge_dist > 0.0:
                glow = (clamp01(1.0 - edge_dist / 18.0)) ** 2.2
                blend_px(buf, w, h, x, y, rim_color[0], rim_color[1], rim_color[2], glow * 0.44)
                continue

            dist_in = -edge_dist
            nd_edge = clamp01(1.0 - dist_in / 26.0)

            # Seamless obsidian smoked-glass interior
            base_c = sample_stops([
                (0.0, (28, 8, 52)),
                (0.48, (8, 12, 34)),
                (1.0, (5, 28, 58)),
            ], t_x)
            core_alpha = lerp(0.88, 0.96, nd_edge ** 1.8)
            blend_px(buf, w, h, x, y, base_c[0], base_c[1], base_c[2], core_alpha)

            # Continuous internal fresnel glass rim glow (no hard x-cutoffs!)
            fresnel = (nd_edge ** 2.3) * 0.56
            blend_px(buf, w, h, x, y, rim_color[0], rim_color[1], rim_color[2], fresnel)

            # Soft continuous magenta-left and cyan-right subsurface glow
            m_glow = math.exp(-((t_x - 0.12) / 0.28) ** 2) * math.exp(-((dy - 18.0) / 48.0) ** 2)
            c_glow = math.exp(-((t_x - 0.88) / 0.28) ** 2) * math.exp(-((dy + 14.0) / 48.0) ** 2)
            blend_px(buf, w, h, x, y, 232, 121, 249, m_glow * 0.42)
            blend_px(buf, w, h, x, y, 34, 211, 238, c_glow * 0.48)

            # Flowing liquid highlight wave ribbon through the middle
            rib_y = math.sin(t_x * math.pi * 2.0 - 0.55) * 18.0
            rib_d = abs(dy - rib_y)
            if rib_d < 20.0:
                ra = ((1.0 - rib_d / 20.0) ** 2.2) * 0.18
                blend_px(buf, w, h, x, y, rim_color[0], rim_color[1], rim_color[2], ra)

            # Smooth specular liquid-glass highlight arcs along upper lobes
            if dy < -18.0 and 2.0 <= dist_in <= 12.0:
                spec_band = clamp01(1.0 - abs(dist_in - 5.2) / 5.2)
                lobe_mask = max(
                    math.exp(-((t_x - 0.18) / 0.16) ** 2),
                    math.exp(-((t_x - 0.82) / 0.16) ** 2),
                )
                blend_px(buf, w, h, x, y, 255, 255, 255, spec_band * lobe_mask * 0.68)

            # Crisp glowing neon double edge
            if dist_in < 4.5:
                b_a = (clamp01(1.0 - dist_in / 4.5)) ** 0.72
                blend_px(buf, w, h, x, y, min(255, rim_color[0] + 45), min(255, rim_color[1] + 45), min(255, rim_color[2] + 45), b_a * 0.98)
                if dist_in < 1.9:
                    blend_px(buf, w, h, x, y, 255, 255, 255, (1.0 - dist_in / 1.9) * 0.55)

    # Subtle curved inner glass lens ring around the left cover/equalizer zone
    stroke_circle(buf, w, h, 108.0, cy, 48.0, 2.0, (240, 230, 255), 0.20)
    return buf


def render_wave_bubbles_frame(frame_idx: int, total_frames: int = 8, w: int = 560, h: int = 210) -> bytearray:
    """Render one seamless looping animation frame of floating 3D glossy iridescent bubbles."""
    buf = bytearray(w * h * 4)
    phase = (frame_idx / float(total_frames)) * 2.0 * math.pi

    # (base_x, base_y, radius, bob_y, drift_x, speed_mult, phase_off, hue_mix, alpha_base)
    bubbles = [
        (168, 28, 17.0, 8.5, 4.0, 1, 0.0, 0.22, 0.96),   # Big top-left iridescent bubble
        (220, 44, 7.5, 6.0, 3.0, 1, 1.4, 0.45, 0.90),    # Small companion top-mid-left
        (434, 24, 9.0, 7.0, -3.5, 1, 2.5, 0.85, 0.92),   # Top-right cyan bubble
        (264, 178, 21.0, 9.5, -5.0, 1, 0.9, 0.14, 0.98), # Hero big bottom-center bubble
        (210, 186, 10.5, 7.0, 3.5, 1, 3.1, 0.28, 0.92),  # Bottom-left medium bubble
        (492, 168, 13.0, 8.0, -4.0, 1, 4.2, 0.92, 0.94), # Bottom-right cyan bubble
        (46, 56, 7.5, 6.5, 2.5, 1, 5.0, 0.08, 0.82),     # Floating edge left bubble
        (524, 74, 6.5, 5.5, -2.0, 1, 1.9, 0.95, 0.84),   # Floating edge right bubble
    ]

    for bx, by, rad, bob_y, drift_x, spd, poff, hmix, abase in bubbles:
        ang = phase * spd + poff
        cx = bx + math.cos(ang) * drift_x
        cy = by + math.sin(ang) * bob_y
        # Subtle breathing shimmer on scale & opacity
        r_mod = rad * (0.93 + 0.09 * math.sin(ang + 0.8))
        a_mod = abase * (0.86 + 0.14 * math.cos(ang - 0.5))
        draw_glossy_bubble(buf, w, h, cx, cy, r_mod, hmix, a_mod)

    return buf


# ---------------------------------------------------------------------------
# Pixel-art Retro Handheld Chassis & Controls (MeloDix Retro 4x2)
# ---------------------------------------------------------------------------

def px_rect(grid_buf, gw, gh, x0, y0, x1, y1, color):
    for y in range(max(0, y0), min(gh, y1)):
        for x in range(max(0, x0), min(gw, x1)):
            grid_buf[y * gw + x] = color


def px_circle(grid_buf, gw, gh, cx, cy, r, color):
    for y in range(max(0, int(cy - r) - 1), min(gh, int(cy + r) + 2)):
        for x in range(max(0, int(cx - r) - 1), min(gw, int(cx + r) + 2)):
            if (x - cx) ** 2 + (y - cy) ** 2 <= r * r:
                grid_buf[y * gw + x] = color


def upscale_grid_to_rgba(grid_buf, gw, gh, scale: int) -> bytearray:
    w, h = gw * scale, gh * scale
    out = bytearray(w * h * 4)
    for gy in range(gh):
        for gx in range(gw):
            col = grid_buf[gy * gw + gx]
            if col is None:
                continue
            r, g, b, a = col
            for sy in range(scale):
                base = ((gy * scale + sy) * w + gx * scale) * 4
                for sx in range(scale):
                    idx = base + sx * 4
                    out[idx] = r
                    out[idx + 1] = g
                    out[idx + 2] = b
                    out[idx + 3] = a
    return out


def render_retro_chassis(scale: int = 4) -> bytearray:
    """Render the lime-green pixel handheld chassis (120x90 grid scaled 4x -> 480x360).

    Replaces the pink heart in the top-right corner with the crisp metallic violet-white
    MeloDix 'M' logo!
    """
    gw, gh = 120, 90
    grid = [None] * (gw * gh)

    OUTLINE = (7, 11, 34, 255)       # #070B22 crisp pixel border
    LIME = (196, 255, 28, 255)       # #C4FF1C main bright lime
    LIME_HI = (232, 255, 92, 255)    # #E8FF5C top bevel highlight
    LIME_MID = (158, 224, 16, 255)   # #9EE010 inner shading
    LIME_DARK = (92, 186, 28, 255)   # #5CBA1C lower bevel
    GREEN_TRIM = (22, 163, 74, 255)  # #16A34A green accent strip
    TEAL = (34, 211, 182, 255)       # #22D3B6 side cyan-teal bumper
    BLUE = (30, 64, 255, 255)        # #1E40FF bottom-left cobalt armor
    BLUE_HI = (56, 152, 255, 255)    # #3898FF top notch & highlight
    BLUE_DARK = (16, 30, 110, 255)   # #101E6E navy slots
    SCREEN_BG = (11, 15, 46, 255)    # #0B0F2E dark CRT interior
    SCREEN_RIM = (38, 44, 112, 255)  # #262C70 inner CRT bevel
    WHITE_HI = (238, 255, 210, 255)  # Top-right subtle dashes

    # Outer silhouette with stepped rounded pixel corners
    def in_chassis(x, y):
        if x < 2 or x > 117 or y < 2 or y > 87:
            return False
        dx = max(0, 8 - x, x - 111)
        dy = max(0, 8 - y, y - 81)
        if dx + dy > 8:
            return False
        # Subtle side indentations like the reference handheld
        if (x < 4 or x > 115) and (y < 24 or y > 68):
            return False
        return True

    # Fill dark outline first
    for y in range(gh):
        for x in range(gw):
            if in_chassis(x, y):
                grid[y * gw + x] = OUTLINE

    # Fill lime body inside 2px outline
    for y in range(gh):
        for x in range(gw):
            if in_chassis(x - 2, y) and in_chassis(x + 2, y) and in_chassis(x, y - 2) and in_chassis(x, y + 2):
                if y <= 6:
                    grid[y * gw + x] = LIME_HI
                elif y >= 81:
                    grid[y * gw + x] = LIME_DARK
                elif y >= 76:
                    grid[y * gw + x] = LIME_MID
                else:
                    grid[y * gw + x] = LIME

    # Extra side teal/green bumpers (left & right middle)
    px_rect(grid, gw, gh, 4, 24, 6, 46, TEAL)
    px_rect(grid, gw, gh, 4, 46, 6, 64, LIME_MID)
    px_rect(grid, gw, gh, 114, 24, 116, 42, TEAL)
    px_rect(grid, gw, gh, 114, 42, 116, 62, LIME_MID)
    px_rect(grid, gw, gh, 112, 34, 114, 48, OUTLINE)

    # Top-center royal blue status notch + bright rim
    px_rect(grid, gw, gh, 39, 4, 80, 12, OUTLINE)
    px_rect(grid, gw, gh, 41, 4, 78, 10, BLUE_HI)
    px_rect(grid, gw, gh, 43, 4, 76, 6, (96, 190, 255, 255))

    # Diagonal lower-left cobalt-blue armor corner & accents
    px_rect(grid, gw, gh, 4, 58, 9, 83, BLUE)
    px_rect(grid, gw, gh, 4, 76, 32, 85, BLUE)
    px_rect(grid, gw, gh, 6, 80, 28, 84, BLUE_DARK)
    # Two little blue LED squares on bottom-left corner
    px_rect(grid, gw, gh, 10, 62, 13, 66, BLUE_HI)
    px_rect(grid, gw, gh, 10, 68, 13, 72, BLUE)
    px_rect(grid, gw, gh, 10, 74, 13, 78, BLUE_HI)
    # Bottom-left bolts
    px_rect(grid, gw, gh, 16, 80, 19, 82, OUTLINE)
    px_rect(grid, gw, gh, 21, 80, 24, 82, OUTLINE)

    # Bottom green accent bar beneath CRT screen
    px_rect(grid, gw, gh, 14, 59, 92, 61, GREEN_TRIM)
    # Subtle pixel-art green lower-right curve
    px_rect(grid, gw, gh, 62, 81, 86, 85, GREEN_TRIM)

    # Bottom-right speaker slots (3 horizontal dark slits + 2 diagonal cobalt stripes)
    px_rect(grid, gw, gh, 102, 64, 109, 66, BLUE_DARK)
    px_rect(grid, gw, gh, 102, 68, 109, 70, BLUE_DARK)
    px_rect(grid, gw, gh, 102, 72, 109, 74, BLUE_DARK)
    for i in range(9):
        px_rect(grid, gw, gh, 90 + i, 82 - i, 93 + i, 83 - i, BLUE)
        px_rect(grid, gw, gh, 98 + i, 82 - i, 101 + i, 83 - i, BLUE)

    # Top-left pixel music note icon (matching reference!)
    note_pts = [
        (16, 6), (17, 6), (18, 6), (19, 6), (20, 6),
        (16, 7), (20, 7),
        (16, 8), (17, 8), (18, 8), (19, 8), (20, 8),
        (16, 9), (20, 9),
        (16, 10), (20, 10),
        (16, 11), (20, 11),
        (14, 12), (15, 12), (16, 12), (18, 12), (19, 12), (20, 12),
        (13, 13), (14, 13), (15, 13), (16, 13), (17, 13), (18, 13), (19, 13), (20, 13),
        (14, 14), (15, 14), (18, 14), (19, 14),
    ]
    for nx, ny in note_pts:
        grid[ny * gw + nx] = OUTLINE

    # Subtle light dashes between blue notch and MeloDix logo (matching reference!)
    px_rect(grid, gw, gh, 83, 7, 92, 9, WHITE_HI)
    px_rect(grid, gw, gh, 84, 11, 92, 13, WHITE_HI)

    # Dark CRT screen bezel (x: 10..109, y: 17..58)
    px_rect(grid, gw, gh, 9, 16, 111, 59, OUTLINE)
    px_rect(grid, gw, gh, 11, 18, 109, 57, SCREEN_RIM)
    px_rect(grid, gw, gh, 12, 19, 108, 56, SCREEN_BG)

    rgba = upscale_grid_to_rgba(grid, gw, gh, scale)

    # Stamp the crisp metallic purple-white MeloDix "M" logo neatly inside the TOP-RIGHT lime bezel
    # (replacing the pink pixel heart from the reference image!)
    draw_melodix_m(rgba, gw * scale, gh * scale, 102.5 * scale, 9.8 * scale, 11.4 * scale, with_outline=True)
    return rgba


def render_retro_dpad(scale: int = 4) -> bytearray:
    """Pixel-art navy D-pad matching the reference handheld (24x24 grid -> 96x96)."""
    gw, gh = 24, 24
    grid = [None] * (gw * gh)
    OUT = (7, 11, 34, 255)
    BODY = (22, 28, 70, 255)
    HI = (46, 58, 122, 255)
    ARROW = (152, 192, 255, 255)

    # Cross shape with outline
    px_rect(grid, gw, gh, 7, 1, 17, 23, OUT)
    px_rect(grid, gw, gh, 1, 7, 23, 17, OUT)
    px_rect(grid, gw, gh, 9, 3, 15, 21, BODY)
    px_rect(grid, gw, gh, 3, 9, 21, 15, BODY)
    # Bevel highlights
    px_rect(grid, gw, gh, 9, 3, 15, 5, HI)
    px_rect(grid, gw, gh, 3, 9, 5, 15, HI)
    # Subtle center recess
    px_rect(grid, gw, gh, 10, 10, 14, 14, (14, 18, 48, 255))
    # Tiny crisp arrow triangles (up, down, left, right)
    for p in ((11, 5), (12, 5), (12, 4), (10, 6), (11, 6), (12, 6), (13, 6)):
        grid[p[1] * gw + p[0]] = ARROW
    for p in ((11, 18), (12, 18), (12, 19), (10, 17), (11, 17), (12, 17), (13, 17)):
        grid[p[1] * gw + p[0]] = ARROW
    for p in ((5, 11), (5, 12), (4, 12), (6, 10), (6, 11), (6, 12), (6, 13)):
        grid[p[1] * gw + p[0]] = ARROW
    for p in ((18, 11), (18, 12), (19, 12), (17, 10), (17, 11), (17, 12), (17, 13)):
        grid[p[1] * gw + p[0]] = ARROW

    return upscale_grid_to_rgba(grid, gw, gh, scale)


def render_retro_play_btn(is_playing: bool, scale: int = 4) -> bytearray:
    """Chunky golden-yellow round pixel Play/Pause button (28x24 grid -> 112x96)."""
    gw, gh = 28, 24
    grid = [None] * (gw * gh)
    OUT = (7, 11, 34, 255)
    GOLD = (250, 204, 21, 255)
    GOLD_HI = (254, 240, 138, 255)
    GOLD_SH = (217, 142, 6, 255)
    ICON = (22, 26, 58, 255)

    cx, cy = 13.5, 11.5
    px_circle(grid, gw, gh, cx, cy, 11.0, OUT)
    px_circle(grid, gw, gh, cx, cy - 0.3, 9.1, GOLD_SH)
    px_circle(grid, gw, gh, cx, cy - 1.1, 8.6, GOLD)
    # Top crescent specular highlight
    for x in range(9, 19):
        if abs(x - cx) < 5:
            grid[4 * gw + x] = GOLD_HI

    if is_playing:
        # Pause bars ||
        px_rect(grid, gw, gh, 9, 7, 12, 16, ICON)
        px_rect(grid, gw, gh, 15, 7, 18, 16, ICON)
    else:
        # Play triangle >
        for i in range(5):
            px_rect(grid, gw, gh, 10 + i, 7 + i, 12 + i, 16 - i, ICON)

    return upscale_grid_to_rgba(grid, gw, gh, scale)


def render_retro_next_btn(scale: int = 4) -> bytearray:
    """Chunky dark-navy round pixel Fast-Forward button >> (22x22 grid -> 88x88)."""
    gw, gh = 22, 22
    grid = [None] * (gw * gh)
    OUT = (7, 11, 34, 255)
    BODY = (22, 28, 70, 255)
    HI = (46, 58, 122, 255)
    GOLD = (250, 204, 21, 255)

    cx, cy = 10.5, 10.5
    px_circle(grid, gw, gh, cx, cy, 9.5, OUT)
    px_circle(grid, gw, gh, cx, cy, 7.6, BODY)
    for x in range(7, 14):
        grid[4 * gw + x] = HI

    # Double golden triangles >>
    for i in range(4):
        px_rect(grid, gw, gh, 6 + i, 7 + i, 7 + i, 14 - i, GOLD)
        px_rect(grid, gw, gh, 11 + i, 7 + i, 12 + i, 14 - i, GOLD)

    return upscale_grid_to_rgba(grid, gw, gh, scale)


def render_retro_cover_placeholder(size: int = 128) -> bytearray:
    """Charming pixel-art twilight city + golden moon placeholder matching the reference cover."""
    gw, gh = 32, 32
    grid = [None] * (gw * gh)

    # Twilight purple -> magenta -> indigo sky
    for y in range(gh):
        t = y / (gh - 1.0)
        sky = sample_stops([(0.0, (46, 16, 101)), (0.45, (147, 51, 234)), (0.78, (236, 72, 153)), (1.0, (251, 146, 60))], t)
        for x in range(gw):
            grid[y * gw + x] = (sky[0], sky[1], sky[2], 255)

    # Warm glowing pixel moon
    px_circle(grid, gw, gh, 22, 9, 4.6, (254, 240, 138, 255))
    px_circle(grid, gw, gh, 22, 9, 3.2, (255, 251, 220, 255))

    # Tiny stars
    for sx, sy in ((5, 4), (11, 6), (16, 3), (28, 5), (8, 12)):
        grid[sy * gw + sx] = (255, 255, 255, 255)

    # Skyline silhouette
    towers = [(0, 21, 5), (5, 17, 4), (9, 22, 5), (14, 15, 4), (18, 20, 6), (24, 16, 5), (29, 19, 3)]
    for tx, ty, tw in towers:
        px_rect(grid, gw, gh, tx, ty, tx + tw, gh, (15, 23, 62, 255))
        for wy in range(ty + 2, gh - 2, 3):
            for wx in range(tx + 1, tx + tw - 1, 2):
                if (wx + wy) % 3 != 0:
                    grid[wy * gw + wx] = (250, 204, 21, 255)

    # Crisp dark border + tiny MeloDix M hint
    for i in range(gw):
        grid[i] = (7, 11, 34, 255)
        grid[(gh - 1) * gw + i] = (7, 11, 34, 255)
        grid[i * gw] = (7, 11, 34, 255)
        grid[i * gw + gw - 1] = (7, 11, 34, 255)

    scale = max(1, size // gw)
    return upscale_grid_to_rgba(grid, gw, gh, scale)


# ---------------------------------------------------------------------------
# Realistic Widget Picker Previews (used by previewImage & previewLayout)
# ---------------------------------------------------------------------------

def render_preview_studio() -> bytearray:
    w, h = 520, 260
    buf = bytearray(w * h * 4)
    x0, y0, x1, y1, r = 10.0, 10.0, w - 10.0, h - 10.0, 36.0

    # Soft outer neon glow
    stroke_round_rect(buf, w, h, x0, y0, x1, y1, r, 10.0, lambda x, y: blend_rgb((168, 85, 247), (56, 189, 248), x / w), 0.25)
    # Dark glass body
    fill_round_rect(buf, w, h, x0, y0, x1, y1, r, lambda x, y: sample_stops([(0.0, (24, 14, 52)), (0.55, (11, 11, 30)), (1.0, (8, 26, 48))], (x + y) / (w + h)), 0.96)
    draw_radial_glow(buf, w, h, 86, h - 24, 140, (168, 85, 247), 0.30)
    draw_radial_glow(buf, w, h, w - 62, h - 22, 150, (56, 189, 248), 0.34)
    # Crisp gradient neon border
    stroke_round_rect(buf, w, h, x0, y0, x1, y1, r, 3.8, lambda x, y: sample_stops([(0.0, (192, 132, 252)), (0.42, (129, 140, 248)), (1.0, (103, 232, 249))], x / w), 0.98)

    # Album cover left with MeloDix emblem
    cx0, cy0, cs = 32.0, 34.0, 122.0
    fill_round_rect(buf, w, h, cx0, cy0, cx0 + cs, cy0 + cs, 20.0, lambda x, y: sample_stops([(0.0, (46, 16, 101)), (0.55, (88, 28, 135)), (1.0, (12, 74, 110))], (x - cx0 + y - cy0) / (2 * cs)), 1.0)
    stroke_round_rect(buf, w, h, cx0, cy0, cx0 + cs, cy0 + cs, 20.0, 3.0, lambda x, y: blend_rgb((103, 232, 249), (232, 121, 249), (y - cy0) / cs), 0.95)
    draw_melodix_m(buf, w, h, cx0 + cs * 0.5, cy0 + cs * 0.52, 78.0, False)

    # Title, artist, favorite heart
    draw_text(buf, w, h, 174, 42, "MeloDix Studio", 3, (255, 255, 255), bold=True, smooth=True)
    draw_text(buf, w, h, 174, 72, "Tu musica HD", 2, (200, 194, 230), bold=False, smooth=True)
    draw_icon_heart(buf, w, h, w - 52, 62, 15, (232, 121, 249), filled=True)

    # Center glowing waveform bars
    bars = 32
    wx0, wx1, wcy = 176.0, w - 34.0, 126.0
    bw = (wx1 - wx0) / (bars * 1.9)
    for i in range(bars):
        t = i / (bars - 1.0)
        env = math.sin(t * math.pi)
        amp = (0.24 + 0.76 * env * (0.55 + 0.45 * math.sin(i * 0.95 + 1.1)))
        hh = max(4.0, 22.0 * amp)
        bx = wx0 + i * bw * 1.9
        mix = 1.0 - abs(t - 0.5) * 2.0
        col = blend_rgb((103, 232, 249), (192, 132, 252), mix)
        fill_round_rect(buf, w, h, bx, wcy - hh, bx + bw, wcy + hh, bw * 0.5, col, 0.96)

    # Progress bar & timestamps
    px0, px1, py = 34.0, w - 34.0, 176.0
    thumb_x = px0 + (px1 - px0) * 0.36
    fill_round_rect(buf, w, h, px0, py - 2.5, px1, py + 2.5, 2.5, (140, 132, 180), 0.38)
    fill_round_rect(buf, w, h, px0, py - 2.5, thumb_x, py + 2.5, 2.5, lambda x, y: blend_rgb((232, 121, 249), (56, 189, 248), (x - px0) / (thumb_x - px0 + 1)), 0.98)
    draw_radial_glow(buf, w, h, thumb_x, py, 12, (192, 132, 252), 0.55)
    fill_circle(buf, w, h, thumb_x, py, 6.2, (255, 255, 255), 1.0)
    draw_text(buf, w, h, 34, 187, "1:08", 2, (206, 200, 232), smooth=True)
    draw_text(buf, w, h, w - 82, 187, "3:04", 2, (206, 200, 232), smooth=True)

    # Bottom 5 transport controls
    ctl_y = 216.0
    # Shuffle icon hint
    draw_segment(buf, w, h, 70, ctl_y - 6, 94, ctl_y + 6, 2.6, (210, 206, 238), 0.92)
    draw_segment(buf, w, h, 70, ctl_y + 6, 94, ctl_y - 6, 2.6, (210, 206, 238), 0.92)
    draw_icon_prev(buf, w, h, 168, ctl_y, 13, (255, 255, 255))
    fill_circle(buf, w, h, w * 0.5, ctl_y, 26, (18, 12, 42), 0.96)
    stroke_circle(buf, w, h, w * 0.5, ctl_y, 26, 3.0, lambda x, y: blend_rgb((192, 132, 252), (56, 189, 248), (x - (w * 0.5 - 26)) / 52.0), 0.98)
    draw_icon_pause(buf, w, h, w * 0.5, ctl_y, 12, (255, 255, 255))
    draw_icon_next(buf, w, h, w - 168, ctl_y, 13, (255, 255, 255))
    stroke_round_rect(buf, w, h, w - 96, ctl_y - 7, w - 68, ctl_y + 7, 5.0, 2.3, (56, 189, 248), 0.92)
    draw_segment(buf, w, h, w - 74, ctl_y - 11, w - 69, ctl_y - 7, 2.0, (56, 189, 248), 0.95)
    draw_segment(buf, w, h, w - 74, ctl_y - 3, w - 69, ctl_y - 7, 2.0, (56, 189, 248), 0.95)
    draw_segment(buf, w, h, w - 90, ctl_y + 11, w - 95, ctl_y + 7, 2.0, (56, 189, 248), 0.95)
    draw_segment(buf, w, h, w - 90, ctl_y + 3, w - 95, ctl_y + 7, 2.0, (56, 189, 248), 0.95)
    return buf


def render_preview_vinyl() -> bytearray:
    w, h = 520, 260
    buf = bytearray(w * h * 4)
    cy = h * 0.5
    left_cx = 130.0
    left_r = 118.0
    x1, y0, y1, r_right = w - 12.0, 12.0, h - 12.0, 44.0

    # Asymmetric capsule body (full circle left blending into rounded right rectangle)
    def in_capsule(x, y):
        if x < left_cx:
            return math.hypot(x - left_cx, y - cy) - left_r
        cx = min(max(x, left_cx), x1 - r_right)
        c_y = min(max(y, y0 + r_right), y1 - r_right)
        if x < x1 - r_right:
            return max(y0 - y, y - y1)
        return math.hypot(x - cx, y - c_y) - r_right

    for y in range(h):
        for x in range(w):
            d = in_capsule(x + 0.5, y + 0.5)
            if d > 12.0:
                continue
            bc = sample_stops([(0.0, (192, 132, 252)), (0.52, (124, 58, 237)), (1.0, (56, 189, 248))], x / w)
            if d > 0.0:
                blend_px(buf, w, h, x, y, bc[0], bc[1], bc[2], ((1.0 - d / 12.0) ** 2.2) * 0.34)
                continue
            fill_c = sample_stops([(0.0, (12, 8, 28)), (0.55, (18, 13, 44)), (1.0, (24, 14, 52))], x / w)
            blend_px(buf, w, h, x, y, fill_c[0], fill_c[1], fill_c[2], 0.96)
            if d > -3.8:
                blend_px(buf, w, h, x, y, bc[0], bc[1], bc[2], clamp01(1.0 + d / 3.8) * 0.96)

    draw_radial_glow(buf, w, h, 140, h - 18, 140, (124, 58, 237), 0.32)
    draw_radial_glow(buf, w, h, w - 30, 32, 120, (56, 189, 248), 0.25)

    # Detailed vinyl disc left
    disc_r = 98.0
    fill_circle(buf, w, h, left_cx, cy, disc_r, lambda x, y: (14, 12, 28) if int(math.hypot(x - left_cx, y - cy)) % 8 < 4 else (24, 20, 44), 1.0)
    for gr in range(54, 94, 7):
        stroke_circle(buf, w, h, left_cx, cy, gr, 1.2, (167, 139, 250), 0.20)
    # Center album label with MeloDix M
    fill_circle(buf, w, h, left_cx, cy, 46.0, lambda x, y: blend_rgb((76, 29, 149), (12, 74, 110), (x + y - left_cx - cy + 92) / 184.0), 1.0)
    stroke_circle(buf, w, h, left_cx, cy, 46.0, 3.0, lambda x, y: blend_rgb((103, 232, 249), (232, 121, 249), x / 260.0), 0.95)
    draw_melodix_m(buf, w, h, left_cx, cy + 2, 56.0, False)

    # Outer glowing circular progress arc + dot
    stroke_circle(buf, w, h, left_cx, cy, 92.0, 3.2, (196, 181, 253), 0.24)
    for i in range(110):
        ang = math.radians(-90 + i * 1.45)
        tx = left_cx + math.cos(ang) * 92.0
        ty = cy + math.sin(ang) * 92.0
        col = blend_rgb((192, 132, 252), (56, 189, 248), i / 110.0)
        fill_circle(buf, w, h, tx, ty, 3.0, col, 0.95)
    end_ang = math.radians(-90 + 110 * 1.45)
    ex, ey = left_cx + math.cos(end_ang) * 92.0, cy + math.sin(end_ang) * 92.0
    draw_radial_glow(buf, w, h, ex, ey, 11, (232, 121, 249), 0.6)
    fill_circle(buf, w, h, ex, ey, 5.2, (250, 224, 255), 1.0)

    # Right column text + 3 controls + mini waveform
    draw_text(buf, w, h, 254, 48, "MeloDix Vinilo", 3, (255, 255, 255), bold=True, smooth=True)
    draw_text(buf, w, h, 254, 78, "Gira tu musica", 2, (198, 192, 228), smooth=True)

    ctl_y = 140.0
    draw_icon_prev(buf, w, h, 294, ctl_y, 13, (255, 255, 255))
    fill_circle(buf, w, h, 366, ctl_y, 28, (18, 12, 42), 0.95)
    stroke_circle(buf, w, h, 366, ctl_y, 28, 3.2, lambda x, y: blend_rgb((192, 132, 252), (56, 189, 248), (x - 338) / 56.0), 0.96)
    draw_icon_pause(buf, w, h, 366, ctl_y, 13, (255, 255, 255))
    draw_icon_next(buf, w, h, 438, ctl_y, 13, (255, 255, 255))

    # Mini waveform bottom-right
    for i in range(22):
        t = i / 21.0
        amp = 0.25 + 0.75 * math.sin(t * math.pi) * (0.55 + 0.45 * math.sin(i * 1.1))
        hh = max(3.0, 15.0 * amp)
        bx = 266 + i * 9.6
        col = blend_rgb((103, 232, 249), (192, 132, 252), 1.0 - abs(t - 0.5) * 2.0)
        fill_round_rect(buf, w, h, bx, 200 - hh, bx + 4.4, 200 + hh, 2.2, col, 0.95)
    return buf


def render_preview_wave(glass_bg: bytearray, bubbles_frame: bytearray) -> bytearray:
    """Composite the liquid glass wave blob + floating bubbles + cover/equalizer + title + play button."""
    w, h = 560, 210
    buf = bytearray(glass_bg)
    # Composite floating bubbles on top
    for i in range(0, len(buf), 4):
        a = bubbles_frame[i + 3] / 255.0
        if a > 0.0:
            blend_px(buf, w, h, (i // 4) % w, (i // 4) // w, bubbles_frame[i], bubbles_frame[i + 1], bubbles_frame[i + 2], a)

    cy = h * 0.5
    # Left glowing circular emblem with equalizer bars (aligned to new SDF left lobe)
    fill_circle(buf, w, h, 108, cy, 38, (14, 12, 38), 0.86)
    stroke_circle(buf, w, h, 108, cy, 38, 2.6, lambda x, y: blend_rgb((232, 121, 249), (103, 232, 249), (x - 70) / 76.0), 0.96)
    eq_h = (12, 22, 30, 20, 28, 16)
    for i, eh in enumerate(eq_h):
        bx = 86 + i * 8.2
        col = blend_rgb((232, 121, 249), (103, 232, 249), i / (len(eq_h) - 1.0))
        fill_round_rect(buf, w, h, bx, cy - eh * 0.5, bx + 4.5, cy + eh * 0.5, 2.2, col, 0.98)

    # Track title & subtitle
    draw_text(buf, w, h, 174, int(cy - 22), "MeloDix Onda", 3, (255, 255, 255), bold=True, smooth=True)
    draw_text(buf, w, h, 174, int(cy + 8), "Burbujas en vivo", 2, (206, 214, 245), smooth=True)

    # Right glossy violet-cyan circular play button (aligned to new SDF right lobe)
    fill_circle(buf, w, h, 456, cy, 36, lambda x, y: blend_rgb((147, 51, 234), (56, 189, 248), (x - 420) / 72.0), 0.95)
    fill_circle(buf, w, h, 456, cy, 30, lambda x, y: blend_rgb((20, 14, 52), (14, 34, 68), (x - 426) / 60.0), 0.94)
    stroke_circle(buf, w, h, 456, cy, 36, 2.6, (255, 255, 255), 0.45)
    draw_icon_play(buf, w, h, 458, cy, 15, (255, 255, 255))
    return buf


def blit_rgba(dst: bytearray, dw: int, dh: int, src: bytearray, sw: int, sh: int, ox: int, oy: int) -> None:
    for y in range(sh):
        dy = oy + y
        if dy < 0 or dy >= dh:
            continue
        for x in range(sw):
            dx = ox + x
            if dx < 0 or dx >= dw:
                continue
            si = (y * sw + x) * 4
            sa = src[si + 3] / 255.0
            if sa > 0.0:
                blend_px(dst, dw, dh, dx, dy, src[si], src[si + 1], src[si + 2], sa)


def render_preview_retro(chassis: bytearray, dpad: bytearray, play_btn: bytearray, next_btn: bytearray, cover: bytearray) -> bytearray:
    """Full pixel-art MeloDix Retro handheld preview matching user's reference with MeloDix M logo."""
    w, h = 480, 360
    buf = bytearray(chassis)

    # Album cover inside CRT screen (top-left of screen)
    blit_rgba(buf, w, h, cover, 96, 96, 62, 86)

    # Crisp white title & golden artist
    draw_text(buf, w, h, 174, 88, "Modo Viajero", 3, (255, 255, 255), bold=True, smooth=False)
    draw_text(buf, w, h, 174, 118, "MeloDix Retro", 2, (253, 224, 71), bold=False, smooth=False)

    # Chunky segmented pixel equalizer (magenta -> purple -> cyan)
    eq_levels = (2, 4, 6, 4, 3, 2, 1, 2, 4, 5, 6, 3, 2)
    eq_x0, eq_y_base = 174, 174
    for i, lv in enumerate(eq_levels):
        t = i / (len(eq_levels) - 1.0)
        col = sample_stops([(0.0, (236, 72, 153)), (0.45, (139, 92, 246)), (1.0, (34, 211, 238))], t)
        bx = eq_x0 + i * 19
        for b in range(lv):
            by = eq_y_base - (b + 1) * 7
            fill_rect(buf, w, h, bx, by, bx + 14, by + 5, col, 1.0)

    # Retro golden progress bar + knob + timestamps
    px0, px1, py = 62, 418, 194
    tx = 204
    fill_rect(buf, w, h, px0, py, px1, py + 7, (49, 46, 129), 1.0)
    fill_rect(buf, w, h, px0, py, tx, py + 7, (250, 204, 21), 1.0)
    fill_rect(buf, w, h, px0, py, tx, py + 2, (254, 240, 138), 1.0)
    fill_circle(buf, w, h, tx, py + 3.5, 9.0, (7, 11, 34), 1.0)
    fill_circle(buf, w, h, tx, py + 3.5, 7.0, (250, 204, 21), 1.0)
    fill_circle(buf, w, h, tx - 1, py + 2.0, 3.0, (254, 240, 138), 0.9)
    draw_text(buf, w, h, 62, 207, "1:24", 2, (255, 255, 255), smooth=False)
    draw_text(buf, w, h, 370, 207, "3:37", 2, (255, 255, 255), smooth=False)

    # Bottom hardware deck buttons (cleanly centered inside lime deck)
    blit_rgba(buf, w, h, dpad, 96, 96, 78, 235)
    blit_rgba(buf, w, h, play_btn, 112, 96, 194, 235)
    blit_rgba(buf, w, h, next_btn, 88, 88, 318, 239)
    return buf


# ---------------------------------------------------------------------------
# Android Resources Generation
# ---------------------------------------------------------------------------

def write_drawable_assets(drawable_nodpi_dir: str) -> None:
    os.makedirs(drawable_nodpi_dir, exist_ok=True)

    # Liquid-glass Wave background + 8 seamless looping floating bubble animation frames
    wave_glass = render_wave_glass_bg(560, 210)
    save_png(os.path.join(drawable_nodpi_dir, "mx_widget_wave_glass.png"), 560, 210, wave_glass)

    bubbles_0 = None
    for i in range(8):
        frame = render_wave_bubbles_frame(i, 8, 560, 210)
        if i == 0:
            bubbles_0 = frame
        save_png(os.path.join(drawable_nodpi_dir, f"mx_wave_bubbles_{i}.png"), 560, 210, frame)

    # Retro pixel-art handheld chassis, buttons & placeholder cover
    retro_chassis = render_retro_chassis(4)
    retro_dpad = render_retro_dpad(4)
    retro_play = render_retro_play_btn(False, 4)
    retro_pause = render_retro_play_btn(True, 4)
    retro_next = render_retro_next_btn(4)
    retro_cover = render_retro_cover_placeholder(96)

    save_png(os.path.join(drawable_nodpi_dir, "mx_widget_retro_chassis.png"), 480, 360, retro_chassis)
    save_png(os.path.join(drawable_nodpi_dir, "mx_retro_dpad.png"), 96, 96, retro_dpad)
    save_png(os.path.join(drawable_nodpi_dir, "mx_retro_btn_play.png"), 112, 96, retro_play)
    save_png(os.path.join(drawable_nodpi_dir, "mx_retro_btn_pause.png"), 112, 96, retro_pause)
    save_png(os.path.join(drawable_nodpi_dir, "mx_retro_btn_next.png"), 88, 88, retro_next)
    save_png(os.path.join(drawable_nodpi_dir, "mx_retro_cover_placeholder.png"), 96, 96, retro_cover)

    # Realistic widget picker previews (unmistakable in MIUI/HyperOS, Samsung, Pixel, etc.)
    save_png(os.path.join(drawable_nodpi_dir, "mx_widget_preview_studio.png"), 520, 260, render_preview_studio())
    save_png(os.path.join(drawable_nodpi_dir, "mx_widget_preview_vinyl.png"), 520, 260, render_preview_vinyl())
    save_png(os.path.join(drawable_nodpi_dir, "mx_widget_preview_wave.png"), 560, 210, render_preview_wave(wave_glass, bubbles_0))
    save_png(os.path.join(drawable_nodpi_dir, "mx_widget_preview_retro.png"), 480, 360, render_preview_retro(retro_chassis, retro_dpad, retro_pause, retro_next, retro_cover))


def write_drawables(drawable_dir: str) -> None:
    # Clean up obsolete Pulso fallback if re-running over an existing android/ tree
    remove_if_exists(os.path.join(drawable_dir, "mx_widget_bg_pulse_fallback.xml"))
    remove_if_exists(os.path.join(drawable_dir, "mx_widget_divider_v.xml"))

    drawables = {
        "ic_mx_play.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#FFFFFF"
                    android:pathData="M8,5.14v13.72c0,0.79 0.87,1.27 1.54,0.84l10.8,-6.86c0.62,-0.39 0.62,-1.29 0,-1.68L9.54,4.3C8.87,3.87 8,4.35 8,5.14z" />
            </vector>
        """,
        "ic_mx_pause.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#FFFFFF"
                    android:pathData="M7,5h3.2c0.55,0 1,0.45 1,1v12c0,0.55 -0.45,1 -1,1H7c-0.55,0 -1,-0.45 -1,-1V6c0,-0.55 0.45,-1 1,-1zM13.8,5H17c0.55,0 1,0.45 1,1v12c0,0.55 -0.45,1 -1,1h-3.2c-0.55,0 -1,-0.45 -1,-1V6c0,-0.55 0.45,-1 1,-1z" />
            </vector>
        """,
        "ic_mx_prev.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#FFFFFF"
                    android:pathData="M6,6h2.2v12H6V6zM9.6,12l8.9,6V6l-8.9,6z" />
            </vector>
        """,
        "ic_mx_next.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#FFFFFF"
                    android:pathData="M15.8,6H18v12h-2.2V6zM5.5,18l8.9,-6l-8.9,-6v12z" />
            </vector>
        """,
        "ic_mx_heart_outline.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#00000000"
                    android:strokeColor="#E2E0F5"
                    android:strokeWidth="1.9"
                    android:strokeLineJoin="round"
                    android:strokeLineCap="round"
                    android:pathData="M12,20.2C12,20.2 4,15.3 4,9.2C4,6.4 6.2,4.2 8.9,4.2C10.5,4.2 11.4,5 12,6.1C12.6,5 13.5,4.2 15.1,4.2C17.8,4.2 20,6.4 20,9.2C20,15.3 12,20.2 12,20.2z" />
            </vector>
        """,
        "ic_mx_heart_filled.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#E879F9"
                    android:pathData="M12,20.6C12,20.6 3.7,15.5 3.7,9.2C3.7,6.2 6,4 8.9,4C10.5,4 11.5,4.8 12,6C12.5,4.8 13.5,4 15.1,4C18,4 20.3,6.2 20.3,9.2C20.3,15.5 12,20.6 12,20.6z" />
            </vector>
        """,
        "ic_mx_shuffle.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#00000000"
                    android:strokeColor="#FFFFFF"
                    android:strokeWidth="1.9"
                    android:strokeLineCap="round"
                    android:strokeLineJoin="round"
                    android:pathData="M4,7h3.2c1.6,0 2.7,0.8 4.4,3.1l2.8,3.8C15.9,16.1 17,17 18.8,17H20M4,17h3.2c1.6,0 2.7,-0.8 4.4,-3.1l0.4,-0.5M14.2,9.8l0.2,-0.3C15.9,7.9 17,7 18.8,7H20M17.5,4.6L20,7l-2.5,2.4M17.5,14.6L20,17l-2.5,2.4" />
            </vector>
        """,
        "ic_mx_repeat.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#00000000"
                    android:strokeColor="#FFFFFF"
                    android:strokeWidth="1.9"
                    android:strokeLineCap="round"
                    android:strokeLineJoin="round"
                    android:pathData="M17,4l3,3l-3,3M4,11V9c0,-1.1 0.9,-2 2,-2h14M7,20l-3,-3l3,-3M20,13v2c0,1.1 -0.9,2 -2,2H4" />
            </vector>
        """,
        "ic_mx_repeat_one.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#00000000"
                    android:strokeColor="#FFFFFF"
                    android:strokeWidth="1.9"
                    android:strokeLineCap="round"
                    android:strokeLineJoin="round"
                    android:pathData="M17,4l3,3l-3,3M4,11V9c0,-1.1 0.9,-2 2,-2h14M7,20l-3,-3l3,-3M20,13v2c0,1.1 -0.9,2 -2,2H4" />
                <path
                    android:fillColor="#FFFFFF"
                    android:pathData="M11.6,10.2h1.2v4.6h-1.1v-3.5l-0.9,0.5v-0.9l0.8,-0.7z" />
            </vector>
        """,
        "mx_widget_btn_ring.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <layer-list xmlns:android="http://schemas.android.com/apk/res/android">
                <item>
                    <shape android:shape="oval">
                        <gradient
                            android:angle="45"
                            android:startColor="#99A855F7"
                            android:centerColor="#886366F1"
                            android:endColor="#9938BDF8" />
                        <padding
                            android:top="2dp"
                            android:bottom="2dp"
                            android:left="2dp"
                            android:right="2dp" />
                    </shape>
                </item>
                <item>
                    <shape android:shape="oval">
                        <solid android:color="#CC0E0A21" />
                    </shape>
                </item>
            </layer-list>
        """,
        "mx_widget_btn_ring_violet.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <layer-list xmlns:android="http://schemas.android.com/apk/res/android">
                <item>
                    <shape android:shape="oval">
                        <gradient
                            android:angle="135"
                            android:startColor="#CCC084FC"
                            android:centerColor="#BB7C3AED"
                            android:endColor="#CC38BDF8" />
                        <padding
                            android:top="2.2dp"
                            android:bottom="2.2dp"
                            android:left="2.2dp"
                            android:right="2.2dp" />
                    </shape>
                </item>
                <item>
                    <shape android:shape="oval">
                        <solid android:color="#D6110B28" />
                    </shape>
                </item>
            </layer-list>
        """,
        "mx_widget_btn_gradient.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <layer-list xmlns:android="http://schemas.android.com/apk/res/android">
                <item>
                    <shape android:shape="oval">
                        <gradient
                            android:angle="45"
                            android:startColor="#CCD946EF"
                            android:centerColor="#CC6366F1"
                            android:endColor="#CC22D3EE" />
                        <padding
                            android:top="2dp"
                            android:bottom="2dp"
                            android:left="2dp"
                            android:right="2dp" />
                    </shape>
                </item>
                <item>
                    <shape android:shape="oval">
                        <gradient
                            android:angle="315"
                            android:startColor="#D67C3AED"
                            android:centerColor="#D63730A3"
                            android:endColor="#D60891B2" />
                    </shape>
                </item>
            </layer-list>
        """,
        "mx_widget_bg_studio_fallback.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <shape xmlns:android="http://schemas.android.com/apk/res/android"
                android:shape="rectangle">
                <corners android:radius="20dp" />
                <gradient
                    android:angle="315"
                    android:startColor="#EE130C2B"
                    android:centerColor="#EE0A0A1E"
                    android:endColor="#EE07162E" />
                <stroke
                    android:width="1.5dp"
                    android:color="#A855F7" />
            </shape>
        """,
        "mx_widget_bg_wave_fallback.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <shape xmlns:android="http://schemas.android.com/apk/res/android"
                android:shape="rectangle">
                <corners android:radius="42dp" />
                <gradient
                    android:angle="0"
                    android:startColor="#EE150A2E"
                    android:centerColor="#EE0B1026"
                    android:endColor="#EE081B33" />
                <stroke
                    android:width="1.5dp"
                    android:color="#38BDF8" />
            </shape>
        """,
    }
    for name, body in drawables.items():
        write_file(os.path.join(drawable_dir, name), body)


def write_strings(values_dir: str) -> None:
    write_file(
        os.path.join(values_dir, "strings_widgets.xml"),
        """
        <?xml version="1.0" encoding="utf-8"?>
        <resources>
            <string name="mx_widget_studio_label">MeloDix Studio</string>
            <string name="mx_widget_studio_desc">Portada luminosa, onda de audio, barra de progreso y controles completos.</string>
            <string name="mx_widget_vinyl_label">MeloDix Vinilo</string>
            <string name="mx_widget_vinyl_desc">Disco de vinilo con aro de progreso neón y controles compactos.</string>
            <string name="mx_widget_wave_label">MeloDix Onda</string>
            <string name="mx_widget_wave_desc">Cápsula líquida neón con burbujas animadas, portada y reproducir/pausa.</string>
            <string name="mx_widget_retro_label">MeloDix Retro</string>
            <string name="mx_widget_retro_desc">Consola pixel-art con ecualizador retro, cruceta y controles clásicos.</string>
        </resources>
        """,
    )


def write_widget_info_xml(xml_dir: str) -> None:
    remove_if_exists(os.path.join(xml_dir, "melodix_widget_pulse_info.xml"))

    specs = [
        (
            "melodix_widget_studio_info.xml",
            "widget_melodix_studio",
            "widget_preview_studio",
            "mx_widget_preview_studio",
            "250dp",
            "120dp",
            "4",
            "2",
            "mx_widget_studio_desc",
        ),
        (
            "melodix_widget_vinyl_info.xml",
            "widget_melodix_vinyl",
            "widget_preview_vinyl",
            "mx_widget_preview_vinyl",
            "250dp",
            "120dp",
            "4",
            "2",
            "mx_widget_vinyl_desc",
        ),
        (
            "melodix_widget_wave_info.xml",
            "widget_melodix_wave",
            "widget_preview_wave",
            "mx_widget_preview_wave",
            "250dp",
            "78dp",
            "4",
            "1",
            "mx_widget_wave_desc",
        ),
        (
            "melodix_widget_retro_info.xml",
            "widget_melodix_retro",
            "widget_preview_retro",
            "mx_widget_preview_retro",
            "250dp",
            "160dp",
            "4",
            "2",
            "mx_widget_retro_desc",
        ),
    ]
    for fname, layout, preview_layout, preview_img, min_w, min_h, cell_w, cell_h, desc in specs:
        write_file(
            os.path.join(xml_dir, fname),
            f"""
            <?xml version="1.0" encoding="utf-8"?>
            <appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
                android:initialLayout="@layout/{layout}"
                android:previewLayout="@layout/{preview_layout}"
                android:previewImage="@drawable/{preview_img}"
                android:description="@string/{desc}"
                android:minWidth="{min_w}"
                android:minHeight="{min_h}"
                android:minResizeWidth="220dp"
                android:minResizeHeight="{min_h}"
                android:targetCellWidth="{cell_w}"
                android:targetCellHeight="{cell_h}"
                android:resizeMode="horizontal|vertical"
                android:updatePeriodMillis="0"
                android:widgetCategory="home_screen" />
            """,
        )


def write_layouts(layout_dir: str) -> None:
    remove_if_exists(os.path.join(layout_dir, "widget_melodix_pulse.xml"))

    # Dedicated launcher picker preview layouts (guarantees crisp full visuals on Android 12+ & HyperOS)
    for key, drawable_name, desc in [
        ("studio", "mx_widget_preview_studio", "Vista previa MeloDix Studio"),
        ("vinyl", "mx_widget_preview_vinyl", "Vista previa MeloDix Vinilo"),
        ("wave", "mx_widget_preview_wave", "Vista previa MeloDix Onda"),
        ("retro", "mx_widget_preview_retro", "Vista previa MeloDix Retro"),
    ]:
        write_file(
            os.path.join(layout_dir, f"widget_preview_{key}.xml"),
            f"""
            <?xml version="1.0" encoding="utf-8"?>
            <FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:padding="4dp">

                <ImageView
                    android:layout_width="match_parent"
                    android:layout_height="match_parent"
                    android:scaleType="fitCenter"
                    android:src="@drawable/{drawable_name}"
                    android:contentDescription="{desc}" />
            </FrameLayout>
            """,
        )

    # 1. MeloDix Studio (4x2)
    write_file(
        os.path.join(layout_dir, "widget_melodix_studio.xml"),
        """
        <?xml version="1.0" encoding="utf-8"?>
        <FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
            android:id="@+id/mx_studio_root"
            android:layout_width="match_parent"
            android:layout_height="match_parent"
            android:padding="2dp">

            <ImageView
                android:id="@+id/mx_studio_bg"
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:scaleType="fitXY"
                android:src="@drawable/mx_widget_bg_studio_fallback"
                android:importantForAccessibility="no" />

            <LinearLayout
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:orientation="vertical"
                android:paddingStart="14dp"
                android:paddingEnd="14dp"
                android:paddingTop="12dp"
                android:paddingBottom="10dp">

                <LinearLayout
                    android:layout_width="match_parent"
                    android:layout_height="0dp"
                    android:layout_weight="1"
                    android:gravity="center_vertical"
                    android:orientation="horizontal">

                    <ImageView
                        android:id="@+id/mx_studio_cover"
                        android:layout_width="76dp"
                        android:layout_height="76dp"
                        android:scaleType="fitCenter"
                        android:contentDescription="Portada" />

                    <LinearLayout
                        android:layout_width="0dp"
                        android:layout_height="match_parent"
                        android:layout_weight="1"
                        android:layout_marginStart="12dp"
                        android:gravity="center_vertical"
                        android:orientation="vertical">

                        <LinearLayout
                            android:layout_width="match_parent"
                            android:layout_height="wrap_content"
                            android:gravity="center_vertical"
                            android:orientation="horizontal">

                            <LinearLayout
                                android:id="@+id/mx_studio_info_tap"
                                android:layout_width="0dp"
                                android:layout_height="wrap_content"
                                android:layout_weight="1"
                                android:orientation="vertical">

                                <TextView
                                    android:id="@+id/mx_studio_title"
                                    android:layout_width="match_parent"
                                    android:layout_height="wrap_content"
                                    android:ellipsize="end"
                                    android:maxLines="1"
                                    android:text="MeloDix"
                                    android:textColor="#FFFFFF"
                                    android:textSize="15sp"
                                    android:textStyle="bold" />

                                <TextView
                                    android:id="@+id/mx_studio_artist"
                                    android:layout_width="match_parent"
                                    android:layout_height="wrap_content"
                                    android:layout_marginTop="1dp"
                                    android:ellipsize="end"
                                    android:maxLines="1"
                                    android:text="Toca para reproducir"
                                    android:textColor="#BEB9D8"
                                    android:textSize="12sp" />
                            </LinearLayout>

                            <ImageButton
                                android:id="@+id/mx_studio_btn_fav"
                                android:layout_width="34dp"
                                android:layout_height="34dp"
                                android:background="@android:color/transparent"
                                android:contentDescription="Favorito"
                                android:padding="6dp"
                                android:scaleType="fitCenter"
                                android:src="@drawable/ic_mx_heart_outline" />
                        </LinearLayout>

                        <ImageView
                            android:id="@+id/mx_studio_wave"
                            android:layout_width="match_parent"
                            android:layout_height="30dp"
                            android:layout_marginTop="4dp"
                            android:scaleType="fitCenter"
                            android:importantForAccessibility="no" />
                    </LinearLayout>
                </LinearLayout>

                <ImageView
                    android:id="@+id/mx_studio_progress"
                    android:layout_width="match_parent"
                    android:layout_height="14dp"
                    android:layout_marginTop="4dp"
                    android:scaleType="fitXY"
                    android:importantForAccessibility="no" />

                <LinearLayout
                    android:layout_width="match_parent"
                    android:layout_height="wrap_content"
                    android:orientation="horizontal">

                    <TextView
                        android:id="@+id/mx_studio_time_cur"
                        android:layout_width="0dp"
                        android:layout_height="wrap_content"
                        android:layout_weight="1"
                        android:text="0:00"
                        android:textColor="#C8C4E0"
                        android:textSize="10.5sp" />

                    <TextView
                        android:id="@+id/mx_studio_time_dur"
                        android:layout_width="wrap_content"
                        android:layout_height="wrap_content"
                        android:text="0:00"
                        android:textColor="#C8C4E0"
                        android:textSize="10.5sp" />
                </LinearLayout>

                <LinearLayout
                    android:layout_width="match_parent"
                    android:layout_height="42dp"
                    android:layout_marginTop="2dp"
                    android:gravity="center_vertical"
                    android:orientation="horizontal">

                    <ImageButton
                        android:id="@+id/mx_studio_btn_shuffle"
                        android:layout_width="0dp"
                        android:layout_height="36dp"
                        android:layout_weight="1"
                        android:background="@android:color/transparent"
                        android:contentDescription="Aleatorio"
                        android:padding="8dp"
                        android:scaleType="fitCenter"
                        android:src="@drawable/ic_mx_shuffle" />

                    <ImageButton
                        android:id="@+id/mx_studio_btn_prev"
                        android:layout_width="0dp"
                        android:layout_height="36dp"
                        android:layout_weight="1"
                        android:background="@android:color/transparent"
                        android:contentDescription="Anterior"
                        android:padding="7dp"
                        android:scaleType="fitCenter"
                        android:src="@drawable/ic_mx_prev" />

                    <FrameLayout
                        android:layout_width="0dp"
                        android:layout_height="match_parent"
                        android:layout_weight="1.15"
                        android:gravity="center">

                        <ImageButton
                            android:id="@+id/mx_studio_btn_play"
                            android:layout_width="40dp"
                            android:layout_height="40dp"
                            android:layout_gravity="center"
                            android:background="@drawable/mx_widget_btn_ring"
                            android:contentDescription="Reproducir o pausar"
                            android:padding="10dp"
                            android:scaleType="fitCenter"
                            android:src="@drawable/ic_mx_play" />
                    </FrameLayout>

                    <ImageButton
                        android:id="@+id/mx_studio_btn_next"
                        android:layout_width="0dp"
                        android:layout_height="36dp"
                        android:layout_weight="1"
                        android:background="@android:color/transparent"
                        android:contentDescription="Siguiente"
                        android:padding="7dp"
                        android:scaleType="fitCenter"
                        android:src="@drawable/ic_mx_next" />

                    <ImageButton
                        android:id="@+id/mx_studio_btn_repeat"
                        android:layout_width="0dp"
                        android:layout_height="36dp"
                        android:layout_weight="1"
                        android:background="@android:color/transparent"
                        android:contentDescription="Repetir"
                        android:padding="8dp"
                        android:scaleType="fitCenter"
                        android:src="@drawable/ic_mx_repeat" />
                </LinearLayout>
            </LinearLayout>
        </FrameLayout>
        """,
    )

    # 2. MeloDix Vinilo (4x2)
    write_file(
        os.path.join(layout_dir, "widget_melodix_vinyl.xml"),
        """
        <?xml version="1.0" encoding="utf-8"?>
        <FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
            android:id="@+id/mx_vinyl_root"
            android:layout_width="match_parent"
            android:layout_height="match_parent"
            android:padding="2dp">

            <ImageView
                android:id="@+id/mx_vinyl_bg"
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:scaleType="fitXY"
                android:src="@drawable/mx_widget_bg_studio_fallback"
                android:importantForAccessibility="no" />

            <LinearLayout
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:gravity="center_vertical"
                android:orientation="horizontal"
                android:paddingStart="6dp"
                android:paddingEnd="14dp"
                android:paddingTop="6dp"
                android:paddingBottom="6dp">

                <ImageView
                    android:id="@+id/mx_vinyl_disc"
                    android:layout_width="136dp"
                    android:layout_height="136dp"
                    android:scaleType="fitCenter"
                    android:contentDescription="Vinilo" />

                <LinearLayout
                    android:layout_width="0dp"
                    android:layout_height="match_parent"
                    android:layout_weight="1"
                    android:layout_marginStart="6dp"
                    android:gravity="center_vertical"
                    android:orientation="vertical">

                    <LinearLayout
                        android:id="@+id/mx_vinyl_info_tap"
                        android:layout_width="match_parent"
                        android:layout_height="wrap_content"
                        android:orientation="vertical">

                        <TextView
                            android:id="@+id/mx_vinyl_title"
                            android:layout_width="match_parent"
                            android:layout_height="wrap_content"
                            android:ellipsize="end"
                            android:maxLines="1"
                            android:text="MeloDix"
                            android:textColor="#FFFFFF"
                            android:textSize="15.5sp"
                            android:textStyle="bold" />

                        <TextView
                            android:id="@+id/mx_vinyl_artist"
                            android:layout_width="match_parent"
                            android:layout_height="wrap_content"
                            android:layout_marginTop="2dp"
                            android:ellipsize="end"
                            android:maxLines="1"
                            android:text="Toca para reproducir"
                            android:textColor="#C2BCDD"
                            android:textSize="12sp" />
                    </LinearLayout>

                    <LinearLayout
                        android:layout_width="match_parent"
                        android:layout_height="48dp"
                        android:layout_marginTop="8dp"
                        android:gravity="center_vertical"
                        android:orientation="horizontal">

                        <ImageButton
                            android:id="@+id/mx_vinyl_btn_prev"
                            android:layout_width="0dp"
                            android:layout_height="38dp"
                            android:layout_weight="1"
                            android:background="@android:color/transparent"
                            android:contentDescription="Anterior"
                            android:padding="7dp"
                            android:scaleType="fitCenter"
                            android:src="@drawable/ic_mx_prev" />

                        <FrameLayout
                            android:layout_width="0dp"
                            android:layout_height="match_parent"
                            android:layout_weight="1.35">

                            <ImageButton
                                android:id="@+id/mx_vinyl_btn_play"
                                android:layout_width="46dp"
                                android:layout_height="46dp"
                                android:layout_gravity="center"
                                android:background="@drawable/mx_widget_btn_ring_violet"
                                android:contentDescription="Reproducir o pausar"
                                android:padding="12dp"
                                android:scaleType="fitCenter"
                                android:src="@drawable/ic_mx_play" />
                        </FrameLayout>

                        <ImageButton
                            android:id="@+id/mx_vinyl_btn_next"
                            android:layout_width="0dp"
                            android:layout_height="38dp"
                            android:layout_weight="1"
                            android:background="@android:color/transparent"
                            android:contentDescription="Siguiente"
                            android:padding="7dp"
                            android:scaleType="fitCenter"
                            android:src="@drawable/ic_mx_next" />
                    </LinearLayout>

                    <ImageView
                        android:id="@+id/mx_vinyl_wave"
                        android:layout_width="match_parent"
                        android:layout_height="22dp"
                        android:layout_marginTop="6dp"
                        android:scaleType="fitCenter"
                        android:importantForAccessibility="no" />
                </LinearLayout>
            </LinearLayout>
        </FrameLayout>
        """,
    )

    # 3. MeloDix Onda (4x1) - Liquid glass blob + ViewFlipper animated 3D glossy floating bubbles
    flipper_items = "\n".join(
        f"""
                <ImageView
                    android:layout_width="match_parent"
                    android:layout_height="match_parent"
                    android:scaleType="fitXY"
                    android:src="@drawable/mx_wave_bubbles_{i}"
                    android:importantForAccessibility="no" />"""
        for i in range(8)
    )
    write_file(
        os.path.join(layout_dir, "widget_melodix_wave.xml"),
        f"""
        <?xml version="1.0" encoding="utf-8"?>
        <FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
            android:id="@+id/mx_wave_root"
            android:layout_width="match_parent"
            android:layout_height="match_parent"
            android:padding="0dp">

            <ImageView
                android:id="@+id/mx_wave_bg"
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:scaleType="fitXY"
                android:src="@drawable/mx_widget_wave_glass"
                android:importantForAccessibility="no" />

            <ViewFlipper
                android:id="@+id/mx_wave_bubbles_flipper"
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:autoStart="true"
                android:flipInterval="500">{flipper_items}
            </ViewFlipper>

            <LinearLayout
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:gravity="center_vertical"
                android:orientation="horizontal"
                android:paddingStart="32dp"
                android:paddingEnd="34dp"
                android:paddingTop="14dp"
                android:paddingBottom="14dp">

                <ImageView
                    android:id="@+id/mx_wave_cover"
                    android:layout_width="46dp"
                    android:layout_height="46dp"
                    android:scaleType="fitCenter"
                    android:contentDescription="Portada" />

                <LinearLayout
                    android:id="@+id/mx_wave_info_tap"
                    android:layout_width="0dp"
                    android:layout_height="wrap_content"
                    android:layout_weight="1"
                    android:layout_marginStart="12dp"
                    android:layout_marginEnd="10dp"
                    android:orientation="vertical">

                    <TextView
                        android:id="@+id/mx_wave_title"
                        android:layout_width="match_parent"
                        android:layout_height="wrap_content"
                        android:ellipsize="end"
                        android:maxLines="1"
                        android:text="MeloDix"
                        android:textColor="#FFFFFF"
                        android:textSize="14.5sp"
                        android:textStyle="bold" />

                    <TextView
                        android:id="@+id/mx_wave_artist"
                        android:layout_width="match_parent"
                        android:layout_height="wrap_content"
                        android:layout_marginTop="1dp"
                        android:ellipsize="end"
                        android:maxLines="1"
                        android:text="Toca para reproducir"
                        android:textColor="#C8D2F2"
                        android:textSize="11.5sp" />
                </LinearLayout>

                <ImageButton
                    android:id="@+id/mx_wave_btn_play"
                    android:layout_width="44dp"
                    android:layout_height="44dp"
                    android:background="@drawable/mx_widget_btn_gradient"
                    android:contentDescription="Reproducir o pausar"
                    android:padding="11dp"
                    android:scaleType="fitCenter"
                    android:src="@drawable/ic_mx_play" />
            </LinearLayout>
        </FrameLayout>
        """,
    )

    # 4. MeloDix Retro (4x2) - Pixel-art lime handheld with MeloDix M logo in top-right corner
    write_file(
        os.path.join(layout_dir, "widget_melodix_retro.xml"),
        """
        <?xml version="1.0" encoding="utf-8"?>
        <FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
            android:id="@+id/mx_retro_root"
            android:layout_width="match_parent"
            android:layout_height="match_parent"
            android:padding="2dp">

            <ImageView
                android:id="@+id/mx_retro_bg"
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:scaleType="fitXY"
                android:src="@drawable/mx_widget_retro_chassis"
                android:importantForAccessibility="no" />

            <LinearLayout
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:orientation="vertical">

                <!-- Top lime bezel bar (note left, notch center, MeloDix M logo top-right) -->
                <LinearLayout
                    android:layout_width="match_parent"
                    android:layout_height="0dp"
                    android:layout_weight="19"
                    android:gravity="center_vertical"
                    android:orientation="horizontal">

                    <FrameLayout
                        android:layout_width="0dp"
                        android:layout_height="match_parent"
                        android:layout_weight="78" />

                    <ImageButton
                        android:id="@+id/mx_retro_btn_logo"
                        android:layout_width="0dp"
                        android:layout_height="match_parent"
                        android:layout_weight="18"
                        android:background="@android:color/transparent"
                        android:contentDescription="Abrir MeloDix" />

                    <FrameLayout
                        android:layout_width="0dp"
                        android:layout_height="match_parent"
                        android:layout_weight="4" />
                </LinearLayout>

                <!-- Dark CRT Screen region (proportionally locked to chassis!) -->
                <LinearLayout
                    android:layout_width="match_parent"
                    android:layout_height="0dp"
                    android:layout_weight="46"
                    android:orientation="horizontal">

                    <FrameLayout
                        android:layout_width="0dp"
                        android:layout_height="match_parent"
                        android:layout_weight="10" />

                    <LinearLayout
                        android:layout_width="0dp"
                        android:layout_height="match_parent"
                        android:layout_weight="80"
                        android:orientation="vertical"
                        android:paddingStart="6dp"
                        android:paddingEnd="6dp"
                        android:paddingTop="5dp"
                        android:paddingBottom="4dp">

                        <LinearLayout
                            android:layout_width="match_parent"
                            android:layout_height="0dp"
                            android:layout_weight="1"
                            android:gravity="center_vertical"
                            android:orientation="horizontal">

                            <ImageView
                                android:id="@+id/mx_retro_cover"
                                android:layout_width="58dp"
                                android:layout_height="58dp"
                                android:scaleType="fitCenter"
                                android:src="@drawable/mx_retro_cover_placeholder"
                                android:contentDescription="Portada" />

                            <LinearLayout
                                android:id="@+id/mx_retro_info_tap"
                                android:layout_width="0dp"
                                android:layout_height="match_parent"
                                android:layout_weight="1"
                                android:layout_marginStart="8dp"
                                android:gravity="center_vertical"
                                android:orientation="vertical">

                                <TextView
                                    android:id="@+id/mx_retro_title"
                                    android:layout_width="match_parent"
                                    android:layout_height="wrap_content"
                                    android:ellipsize="end"
                                    android:fontFamily="monospace"
                                    android:maxLines="1"
                                    android:text="MeloDix"
                                    android:textColor="#FFFFFF"
                                    android:textSize="13.5sp"
                                    android:textStyle="bold" />

                                <TextView
                                    android:id="@+id/mx_retro_artist"
                                    android:layout_width="match_parent"
                                    android:layout_height="wrap_content"
                                    android:ellipsize="end"
                                    android:fontFamily="monospace"
                                    android:maxLines="1"
                                    android:text="Modo Retro"
                                    android:textColor="#FDE047"
                                    android:textSize="11sp" />

                                <ImageView
                                    android:id="@+id/mx_retro_eq"
                                    android:layout_width="match_parent"
                                    android:layout_height="22dp"
                                    android:layout_marginTop="2dp"
                                    android:scaleType="fitXY"
                                    android:importantForAccessibility="no" />
                            </LinearLayout>
                        </LinearLayout>

                        <ImageView
                            android:id="@+id/mx_retro_progress"
                            android:layout_width="match_parent"
                            android:layout_height="12dp"
                            android:layout_marginTop="2dp"
                            android:scaleType="fitXY"
                            android:importantForAccessibility="no" />

                        <LinearLayout
                            android:layout_width="match_parent"
                            android:layout_height="wrap_content"
                            android:orientation="horizontal">

                            <TextView
                                android:id="@+id/mx_retro_time_cur"
                                android:layout_width="0dp"
                                android:layout_height="wrap_content"
                                android:layout_weight="1"
                                android:fontFamily="monospace"
                                android:text="0:00"
                                android:textColor="#FFFFFF"
                                android:textSize="9.5sp" />

                            <TextView
                                android:id="@+id/mx_retro_time_dur"
                                android:layout_width="wrap_content"
                                android:layout_height="wrap_content"
                                android:fontFamily="monospace"
                                android:text="0:00"
                                android:textColor="#FFFFFF"
                                android:textSize="9.5sp" />
                        </LinearLayout>
                    </LinearLayout>

                    <FrameLayout
                        android:layout_width="0dp"
                        android:layout_height="match_parent"
                        android:layout_weight="10" />
                </LinearLayout>

                <FrameLayout
                    android:layout_width="match_parent"
                    android:layout_height="0dp"
                    android:layout_weight="2" />

                <!-- Bottom hardware control deck: D-pad + Golden Play/Pause + Navy Fast-Forward -->
                <LinearLayout
                    android:layout_width="match_parent"
                    android:layout_height="0dp"
                    android:layout_weight="27"
                    android:gravity="center_vertical"
                    android:orientation="horizontal">

                    <FrameLayout
                        android:layout_width="0dp"
                        android:layout_height="match_parent"
                        android:layout_weight="14" />

                    <!-- Pixel D-pad with 4 real interactive directions -->
                    <FrameLayout
                        android:layout_width="0dp"
                        android:layout_height="match_parent"
                        android:layout_weight="24">

                        <ImageView
                            android:layout_width="match_parent"
                            android:layout_height="match_parent"
                            android:scaleType="fitCenter"
                            android:src="@drawable/mx_retro_dpad"
                            android:importantForAccessibility="no" />

                        <LinearLayout
                            android:layout_width="match_parent"
                            android:layout_height="match_parent"
                            android:orientation="vertical">

                            <ImageButton
                                android:id="@+id/mx_retro_dpad_up"
                                android:layout_width="match_parent"
                                android:layout_height="0dp"
                                android:layout_weight="1"
                                android:background="@android:color/transparent"
                                android:contentDescription="Aleatorio" />

                            <LinearLayout
                                android:layout_width="match_parent"
                                android:layout_height="0dp"
                                android:layout_weight="1.2"
                                android:orientation="horizontal">

                                <ImageButton
                                    android:id="@+id/mx_retro_dpad_left"
                                    android:layout_width="0dp"
                                    android:layout_height="match_parent"
                                    android:layout_weight="1"
                                    android:background="@android:color/transparent"
                                    android:contentDescription="Anterior" />

                                <ImageButton
                                    android:id="@+id/mx_retro_dpad_right"
                                    android:layout_width="0dp"
                                    android:layout_height="match_parent"
                                    android:layout_weight="1"
                                    android:background="@android:color/transparent"
                                    android:contentDescription="Siguiente" />
                            </LinearLayout>

                            <ImageButton
                                android:id="@+id/mx_retro_dpad_down"
                                android:layout_width="match_parent"
                                android:layout_height="0dp"
                                android:layout_weight="1"
                                android:background="@android:color/transparent"
                                android:contentDescription="Repetir" />
                        </LinearLayout>
                    </FrameLayout>

                    <FrameLayout
                        android:layout_width="0dp"
                        android:layout_height="match_parent"
                        android:layout_weight="4" />

                    <ImageButton
                        android:id="@+id/mx_retro_btn_play"
                        android:layout_width="0dp"
                        android:layout_height="match_parent"
                        android:layout_weight="24"
                        android:background="@android:color/transparent"
                        android:contentDescription="Reproducir o pausar"
                        android:scaleType="fitCenter"
                        android:src="@drawable/mx_retro_btn_play" />

                    <FrameLayout
                        android:layout_width="0dp"
                        android:layout_height="match_parent"
                        android:layout_weight="4" />

                    <ImageButton
                        android:id="@+id/mx_retro_btn_next"
                        android:layout_width="0dp"
                        android:layout_height="match_parent"
                        android:layout_weight="20"
                        android:background="@android:color/transparent"
                        android:contentDescription="Siguiente"
                        android:padding="2dp"
                        android:scaleType="fitCenter"
                        android:src="@drawable/mx_retro_btn_next" />

                    <FrameLayout
                        android:layout_width="0dp"
                        android:layout_height="match_parent"
                        android:layout_weight="10" />
                </LinearLayout>

                <FrameLayout
                    android:layout_width="match_parent"
                    android:layout_height="0dp"
                    android:layout_weight="6" />
            </LinearLayout>
        </FrameLayout>
        """,
    )


def write_java_classes(java_pkg_dir: str) -> None:
    remove_if_exists(os.path.join(java_pkg_dir, "MeloDixWidgetPulseProvider.java"))

    write_file(
        os.path.join(java_pkg_dir, "MeloDixWidgetState.java"),
        """
        package com.melodix.app;

        import android.content.Context;
        import android.content.SharedPreferences;
        import android.graphics.Bitmap;
        import android.graphics.BitmapFactory;
        import java.io.File;
        import java.io.FileOutputStream;

        public final class MeloDixWidgetState {
            private static final String PREFS_NAME = "melodix_widget_state";
            private static final String ART_FILENAME = "melodix_widget_art.jpg";

            private static Bitmap cachedArt = null;
            private static String cachedArtUrl = "";

            public String trackId = "";
            public String title = "MeloDix";
            public String artist = "Toca para reproducir";
            public String coverUrl = "";
            public long durationSec = 0;
            public long positionSec = 0;
            public boolean isPlaying = false;
            public boolean isFavorite = false;
            public boolean shuffle = false;
            public String repeatMode = "off";

            private static SharedPreferences prefs(Context ctx) {
                return ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            }

            public static MeloDixWidgetState load(Context ctx) {
                SharedPreferences sp = prefs(ctx);
                MeloDixWidgetState s = new MeloDixWidgetState();
                s.trackId = sp.getString("trackId", "");
                s.title = sp.getString("title", "MeloDix");
                s.artist = sp.getString("artist", "Toca para reproducir");
                s.coverUrl = sp.getString("coverUrl", "");
                s.durationSec = Math.max(0L, sp.getLong("durationSec", 0L));
                s.positionSec = Math.max(0L, sp.getLong("positionSec", 0L));
                s.isPlaying = sp.getBoolean("isPlaying", false);
                s.isFavorite = sp.getBoolean("isFavorite", false);
                s.shuffle = sp.getBoolean("shuffle", false);
                s.repeatMode = sp.getString("repeatMode", "off");
                return s;
            }

            public void save(Context ctx) {
                prefs(ctx).edit()
                    .putString("trackId", trackId == null ? "" : trackId)
                    .putString("title", (title == null || title.isEmpty()) ? "MeloDix" : title)
                    .putString("artist", (artist == null || artist.isEmpty()) ? "Toca para reproducir" : artist)
                    .putString("coverUrl", coverUrl == null ? "" : coverUrl)
                    .putLong("durationSec", Math.max(0L, durationSec))
                    .putLong("positionSec", Math.max(0L, positionSec))
                    .putBoolean("isPlaying", isPlaying)
                    .putBoolean("isFavorite", isFavorite)
                    .putBoolean("shuffle", shuffle)
                    .putString("repeatMode", repeatMode == null ? "off" : repeatMode)
                    .apply();
            }

            public float progressFraction() {
                if (durationSec <= 0L) return 0f;
                float f = (float) positionSec / (float) durationSec;
                return Math.max(0f, Math.min(1f, f));
            }

            public static String formatTime(long sec) {
                long clamped = Math.max(0L, sec);
                long m = clamped / 60L;
                long s = clamped % 60L;
                return m + ":" + (s < 10 ? "0" + s : String.valueOf(s));
            }

            public static synchronized void saveArtwork(Context ctx, String url, Bitmap bmp) {
                if (bmp == null || ctx == null) return;
                try {
                    int maxDim = 256;
                    int w = bmp.getWidth();
                    int h = bmp.getHeight();
                    Bitmap scaled = bmp;
                    if (w > maxDim || h > maxDim) {
                        float scale = Math.min((float) maxDim / Math.max(1, w), (float) maxDim / Math.max(1, h));
                        int nw = Math.max(1, Math.round(w * scale));
                        int nh = Math.max(1, Math.round(h * scale));
                        scaled = Bitmap.createScaledBitmap(bmp, nw, nh, true);
                    }
                    File out = new File(ctx.getApplicationContext().getCacheDir(), ART_FILENAME);
                    try (FileOutputStream fos = new FileOutputStream(out)) {
                        scaled.compress(Bitmap.CompressFormat.JPEG, 86, fos);
                    }
                    cachedArt = scaled;
                    cachedArtUrl = url == null ? "" : url;
                } catch (Exception ignored) {
                }
            }

            public static synchronized void clearArtwork(Context ctx) {
                cachedArt = null;
                cachedArtUrl = "";
                try {
                    File f = new File(ctx.getApplicationContext().getCacheDir(), ART_FILENAME);
                    if (f.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                } catch (Exception ignored) {
                }
            }

            public static synchronized Bitmap loadArtwork(Context ctx, String expectedUrl) {
                if (expectedUrl == null || expectedUrl.isEmpty()) {
                    return null;
                }
                if (cachedArt != null && !cachedArt.isRecycled() && expectedUrl.equals(cachedArtUrl)) {
                    return cachedArt;
                }
                try {
                    File f = new File(ctx.getApplicationContext().getCacheDir(), ART_FILENAME);
                    if (!f.exists()) return null;
                    Bitmap bmp = BitmapFactory.decodeFile(f.getAbsolutePath());
                    if (bmp != null) {
                        cachedArt = bmp;
                        cachedArtUrl = expectedUrl;
                    }
                    return bmp;
                } catch (Exception ignored) {
                    return null;
                }
            }
        }
        """,
    )

    write_file(
        os.path.join(java_pkg_dir, "MeloDixWidgetRenderer.java"),
        """
        package com.melodix.app;

        import android.graphics.Bitmap;
        import android.graphics.BitmapShader;
        import android.graphics.Canvas;
        import android.graphics.Color;
        import android.graphics.LinearGradient;
        import android.graphics.Matrix;
        import android.graphics.Paint;
        import android.graphics.Path;
        import android.graphics.RadialGradient;
        import android.graphics.RectF;
        import android.graphics.Shader;

        /**
         * Pure Android Canvas renderer for MeloDix's 4 home-screen widgets (Studio, Vinilo, Onda, Retro).
         * Keeps bitmap dimensions compact so RemoteViews Binder payloads stay well below 1 MB.
         */
        public final class MeloDixWidgetRenderer {
            private static final int CYAN = Color.parseColor("#38BDF8");
            private static final int CYAN_BRIGHT = Color.parseColor("#67E8F9");
            private static final int INDIGO = Color.parseColor("#6366F1");
            private static final int VIOLET = Color.parseColor("#9333EA");
            private static final int PURPLE_BRIGHT = Color.parseColor("#C084FC");
            private static final int MAGENTA = Color.parseColor("#D946EF");

            private static Bitmap studioBgCache = null;
            private static Bitmap vinylBgCache = null;

            private MeloDixWidgetRenderer() {}

            public static Bitmap getStudioBackground() {
                if (studioBgCache != null && !studioBgCache.isRecycled()) return studioBgCache;
                int w = 360, h = 180;
                Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                float pad = 6f;
                float r = 28f;
                RectF rect = new RectF(pad, pad, w - pad, h - pad);

                Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
                glow.setStyle(Paint.Style.STROKE);
                glow.setShader(new LinearGradient(0, 0, w, h,
                    new int[]{0xFF9333EA, 0xFF6366F1, 0xFF38BDF8},
                    new float[]{0f, 0.5f, 1f}, Shader.TileMode.CLAMP));
                glow.setStrokeWidth(10f);
                glow.setAlpha(45);
                c.drawRoundRect(rect, r, r, glow);
                glow.setStrokeWidth(5f);
                glow.setAlpha(95);
                c.drawRoundRect(rect, r, r, glow);

                Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
                fill.setShader(new LinearGradient(0, 0, w, h,
                    new int[]{0xF0150E2E, 0xF20A0A1E, 0xF008162C},
                    new float[]{0f, 0.52f, 1f}, Shader.TileMode.CLAMP));
                c.drawRoundRect(rect, r, r, fill);

                Paint aurora = new Paint(Paint.ANTI_ALIAS_FLAG);
                c.save();
                Path clip = new Path();
                clip.addRoundRect(rect, r, r, Path.Direction.CW);
                c.clipPath(clip);
                aurora.setShader(new RadialGradient(w * 0.14f, h * 0.92f, h * 0.95f,
                    0x55A855F7, 0x00A855F7, Shader.TileMode.CLAMP));
                c.drawRect(rect, aurora);
                aurora.setShader(new RadialGradient(w * 0.92f, h * 0.92f, h * 0.95f,
                    0x6638BDF8, 0x0038BDF8, Shader.TileMode.CLAMP));
                c.drawRect(rect, aurora);
                aurora.setShader(new RadialGradient(w * 0.18f, h * 0.18f, h * 0.85f,
                    0x3038BDF8, 0x0038BDF8, Shader.TileMode.CLAMP));
                c.drawRect(rect, aurora);
                c.restore();

                Paint border = new Paint(Paint.ANTI_ALIAS_FLAG);
                border.setStyle(Paint.Style.STROKE);
                border.setStrokeWidth(2.4f);
                border.setShader(new LinearGradient(0, 0, w, h,
                    new int[]{0xFFC084FC, 0xFF818CF8, 0xFF38BDF8, 0xFF67E8F9},
                    new float[]{0f, 0.35f, 0.72f, 1f}, Shader.TileMode.CLAMP));
                c.drawRoundRect(rect, r, r, border);

                studioBgCache = bmp;
                return bmp;
            }

            public static Bitmap getVinylBackground() {
                if (vinylBgCache != null && !vinylBgCache.isRecycled()) return vinylBgCache;
                int w = 360, h = 180;
                Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);

                Path body = new Path();
                float pad = 6f;
                float rRight = 32f;
                float cy = h * 0.5f;
                float leftCx = 90f;
                float leftR = h * 0.5f - pad;
                body.moveTo(leftCx, pad);
                body.lineTo(w - pad - rRight, pad);
                body.quadTo(w - pad, pad, w - pad, pad + rRight);
                body.lineTo(w - pad, h - pad - rRight);
                body.quadTo(w - pad, h - pad, w - pad - rRight, h - pad);
                body.lineTo(leftCx, h - pad);
                body.arcTo(new RectF(leftCx - leftR, cy - leftR, leftCx + leftR, cy + leftR), 90f, 180f, false);
                body.close();

                Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
                glow.setStyle(Paint.Style.STROKE);
                glow.setShader(new LinearGradient(0, 0, w, h,
                    new int[]{0xFFC084FC, 0xFF7C3AED, 0xFF38BDF8},
                    new float[]{0f, 0.55f, 1f}, Shader.TileMode.CLAMP));
                glow.setStrokeWidth(9f);
                glow.setAlpha(48);
                c.drawPath(body, glow);
                glow.setStrokeWidth(4.5f);
                glow.setAlpha(95);
                c.drawPath(body, glow);

                Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
                fill.setShader(new LinearGradient(0, 0, w, h,
                    new int[]{0xF2090617, 0xF0110D2B, 0xF0130C30},
                    new float[]{0f, 0.5f, 1f}, Shader.TileMode.CLAMP));
                c.drawPath(body, fill);

                c.save();
                c.clipPath(body);
                Paint mist = new Paint(Paint.ANTI_ALIAS_FLAG);
                mist.setShader(new RadialGradient(w * 0.25f, h * 0.96f, h * 1.1f,
                    0x557C3AED, 0x007C3AED, Shader.TileMode.CLAMP));
                c.drawRect(0, 0, w, h, mist);
                mist.setShader(new RadialGradient(w * 0.92f, h * 0.14f, h * 0.85f,
                    0x3638BDF8, 0x0038BDF8, Shader.TileMode.CLAMP));
                c.drawRect(0, 0, w, h, mist);
                c.restore();

                Paint border = new Paint(Paint.ANTI_ALIAS_FLAG);
                border.setStyle(Paint.Style.STROKE);
                border.setStrokeWidth(2.2f);
                border.setShader(new LinearGradient(0, h, w, 0,
                    new int[]{0xFFC084FC, 0xFF7C3AED, 0xFF38BDF8},
                    new float[]{0f, 0.52f, 1f}, Shader.TileMode.CLAMP));
                c.drawPath(body, border);

                vinylBgCache = bmp;
                return bmp;
            }

            public static Bitmap renderRoundedCover(Bitmap art, int size, boolean withNeonRing) {
                Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                float pad = Math.max(3f, size * 0.03f);
                float r = size * 0.15f;
                RectF rect = new RectF(pad, pad, size - pad, size - pad);

                Paint bg = new Paint(Paint.ANTI_ALIAS_FLAG);
                bg.setShader(new LinearGradient(0, 0, size, size,
                    0xFF1A103C, 0xFF0A1D3D, Shader.TileMode.CLAMP));
                c.drawRoundRect(rect, r, r, bg);

                if (art != null && !art.isRecycled()) {
                    drawCroppedBitmap(c, art, rect, r, false);
                } else {
                    drawPlaceholderEmblem(c, rect, size);
                }

                if (withNeonRing) {
                    Paint rim = new Paint(Paint.ANTI_ALIAS_FLAG);
                    rim.setStyle(Paint.Style.STROKE);
                    rim.setStrokeWidth(Math.max(2f, size * 0.018f));
                    rim.setShader(new LinearGradient(0, 0, size, size,
                        new int[]{CYAN_BRIGHT, INDIGO, MAGENTA},
                        new float[]{0f, 0.5f, 1f}, Shader.TileMode.CLAMP));
                    c.drawRoundRect(rect, r, r, rim);
                }
                return bmp;
            }

            /** Circular liquid-glass cover (or glowing equalizer when idle) for MeloDix Onda. */
            public static Bitmap renderWaveCover(Bitmap art, int size, boolean isPlaying, int seed) {
                Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                float cx = size * 0.5f;
                float cy = size * 0.5f;
                float rad = size * 0.44f;

                Paint bg = new Paint(Paint.ANTI_ALIAS_FLAG);
                bg.setShader(new LinearGradient(0, 0, size, size,
                    0xCC1E1042, 0xCC0A2246, Shader.TileMode.CLAMP));
                c.drawCircle(cx, cy, rad, bg);

                if (art != null && !art.isRecycled()) {
                    RectF rect = new RectF(cx - rad, cy - rad, cx + rad, cy + rad);
                    drawCroppedBitmap(c, art, rect, rad, true);
                } else {
                    // Glowing cyan -> magenta equalizer bars inside glass circle
                    int bars = 6;
                    float gap = size * 0.045f;
                    float bw = (rad * 1.32f - gap * (bars - 1)) / bars;
                    float startX = cx - (bars * bw + (bars - 1) * gap) * 0.5f;
                    float[] heights = new float[]{0.35f, 0.62f, 0.88f, 0.56f, 0.80f, 0.42f};
                    Paint bp = new Paint(Paint.ANTI_ALIAS_FLAG);
                    for (int i = 0; i < bars; i++) {
                        float t = i / (float) (bars - 1);
                        float mod = isPlaying ? (0.72f + 0.28f * (float) Math.sin(seed * 1.1f + i * 1.4f)) : 0.62f;
                        float hh = Math.max(bw * 0.7f, rad * 0.65f * heights[i] * mod);
                        float bx = startX + i * (bw + gap);
                        bp.setShader(new LinearGradient(bx, cy - hh, bx, cy + hh,
                            blendColor(MAGENTA, CYAN_BRIGHT, t),
                            blendColor(VIOLET, CYAN, t),
                            Shader.TileMode.CLAMP));
                        c.drawRoundRect(new RectF(bx, cy - hh, bx + bw, cy + hh), bw * 0.5f, bw * 0.5f, bp);
                    }
                }

                Paint rim = new Paint(Paint.ANTI_ALIAS_FLAG);
                rim.setStyle(Paint.Style.STROKE);
                rim.setStrokeWidth(Math.max(2.4f, size * 0.028f));
                rim.setShader(new LinearGradient(0, size, size, 0,
                    new int[]{MAGENTA, PURPLE_BRIGHT, CYAN_BRIGHT},
                    new float[]{0f, 0.5f, 1f}, Shader.TileMode.CLAMP));
                c.drawCircle(cx, cy, rad, rim);
                return bmp;
            }

            /** Crisp square pixel-bordered cover for MeloDix Retro. */
            public static Bitmap renderRetroCover(Bitmap art, int size) {
                Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                float pad = 3f;
                RectF rect = new RectF(pad, pad, size - pad, size - pad);
                if (art != null && !art.isRecycled()) {
                    drawCroppedBitmap(c, art, rect, 2f, false);
                } else {
                    return null;
                }
                Paint border = new Paint(Paint.ANTI_ALIAS_FLAG);
                border.setStyle(Paint.Style.STROKE);
                border.setStrokeWidth(4f);
                border.setColor(0xFF070B22);
                c.drawRect(rect, border);
                return bmp;
            }

            private static void drawCroppedBitmap(Canvas c, Bitmap art, RectF rect, float radius, boolean isCircle) {
                BitmapShader shader = new BitmapShader(art, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
                Matrix m = new Matrix();
                float innerW = rect.width();
                float innerH = rect.height();
                float scale = Math.max(innerW / Math.max(1, art.getWidth()), innerH / Math.max(1, art.getHeight()));
                float dx = rect.left + (innerW - art.getWidth() * scale) * 0.5f;
                float dy = rect.top + (innerH - art.getHeight() * scale) * 0.5f;
                m.setScale(scale, scale);
                m.postTranslate(dx, dy);
                shader.setLocalMatrix(m);
                Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
                p.setShader(shader);
                if (isCircle) {
                    c.drawCircle(rect.centerX(), rect.centerY(), innerW * 0.5f, p);
                } else {
                    c.drawRoundRect(rect, radius, radius, p);
                }
            }

            private static void drawPlaceholderEmblem(Canvas c, RectF rect, int size) {
                float cx = rect.centerX();
                float cy = rect.centerY();
                float ringR = rect.width() * 0.34f;
                Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
                ring.setStyle(Paint.Style.STROKE);
                ring.setStrokeWidth(Math.max(2.5f, size * 0.045f));
                ring.setShader(new LinearGradient(cx - ringR, cy - ringR, cx + ringR, cy + ringR,
                    CYAN_BRIGHT, MAGENTA, Shader.TileMode.CLAMP));
                c.drawCircle(cx, cy, ringR, ring);

                Path mPath = new Path();
                float mw = ringR * 0.62f;
                float mh = ringR * 0.58f;
                mPath.moveTo(cx - mw, cy + mh * 0.72f);
                mPath.lineTo(cx - mw, cy - mh * 0.7f);
                mPath.lineTo(cx, cy + mh * 0.16f);
                mPath.lineTo(cx + mw, cy - mh * 0.7f);
                mPath.lineTo(cx + mw, cy + mh * 0.72f);
                Paint mPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                mPaint.setStyle(Paint.Style.STROKE);
                mPaint.setStrokeCap(Paint.Cap.ROUND);
                mPaint.setStrokeJoin(Paint.Join.ROUND);
                mPaint.setStrokeWidth(Math.max(2.8f, size * 0.055f));
                mPaint.setColor(Color.WHITE);
                c.drawPath(mPath, mPaint);
            }

            public static Bitmap renderVinylDisc(Bitmap art, int size, float progress, long positionSec, boolean isPlaying) {
                Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                float cx = size * 0.5f;
                float cy = size * 0.5f;
                float outerR = size * 0.44f;

                Paint halo = new Paint(Paint.ANTI_ALIAS_FLAG);
                halo.setShader(new RadialGradient(cx, cy, size * 0.5f,
                    0x557C3AED, 0x00000000, Shader.TileMode.CLAMP));
                c.drawCircle(cx, cy, size * 0.5f, halo);

                Paint vinyl = new Paint(Paint.ANTI_ALIAS_FLAG);
                vinyl.setShader(new RadialGradient(cx, cy, outerR,
                    new int[]{0xFF0A0814, 0xFF171329, 0xFF0A0814, 0xFF1A1530, 0xFF07060F},
                    new float[]{0.35f, 0.56f, 0.72f, 0.87f, 1f}, Shader.TileMode.CLAMP));
                c.drawCircle(cx, cy, outerR, vinyl);

                Paint groove = new Paint(Paint.ANTI_ALIAS_FLAG);
                groove.setStyle(Paint.Style.STROKE);
                groove.setStrokeWidth(1.0f);
                for (float f = 0.52f; f <= 0.94f; f += 0.06f) {
                    groove.setColor(0x28A78BFA);
                    c.drawCircle(cx, cy, outerR * f, groove);
                }

                float sheenAngle = isPlaying ? (positionSec * 12f) % 360f : 28f;
                c.save();
                c.rotate(sheenAngle, cx, cy);
                Paint sheen = new Paint(Paint.ANTI_ALIAS_FLAG);
                sheen.setStyle(Paint.Style.STROKE);
                sheen.setStrokeWidth(outerR * 0.34f);
                sheen.setColor(0x16C4B5FD);
                RectF sr = new RectF(cx - outerR * 0.72f, cy - outerR * 0.72f, cx + outerR * 0.72f, cy + outerR * 0.72f);
                c.drawArc(sr, -28f, 44f, false, sheen);
                c.drawArc(sr, 152f, 44f, false, sheen);
                c.restore();

                float artR = outerR * 0.48f;
                RectF ar = new RectF(cx - artR, cy - artR, cx + artR, cy + artR);
                if (art != null && !art.isRecycled()) {
                    drawCroppedBitmap(c, art, ar, artR, true);
                } else {
                    Paint bg = new Paint(Paint.ANTI_ALIAS_FLAG);
                    bg.setShader(new LinearGradient(ar.left, ar.top, ar.right, ar.bottom,
                        0xFF2E1065, 0xFF0C4A6E, Shader.TileMode.CLAMP));
                    c.drawCircle(cx, cy, artR, bg);
                    drawPlaceholderEmblem(c, ar, Math.round(artR * 2f));
                }

                Paint artRim = new Paint(Paint.ANTI_ALIAS_FLAG);
                artRim.setStyle(Paint.Style.STROKE);
                artRim.setStrokeWidth(2.6f);
                artRim.setShader(new LinearGradient(cx - artR, cy - artR, cx + artR, cy + artR,
                    CYAN_BRIGHT, MAGENTA, Shader.TileMode.CLAMP));
                c.drawCircle(cx, cy, artR, artRim);

                float arcR = outerR * 0.94f;
                RectF arcRect = new RectF(cx - arcR, cy - arcR, cx + arcR, cy + arcR);
                Paint track = new Paint(Paint.ANTI_ALIAS_FLAG);
                track.setStyle(Paint.Style.STROKE);
                track.setStrokeWidth(3.2f);
                track.setColor(0x30C4B5FD);
                c.drawCircle(cx, cy, arcR, track);

                float sweep = Math.max(12f, Math.min(360f, progress * 360f));
                float startAngle = -88f;
                Paint arcGlow = new Paint(Paint.ANTI_ALIAS_FLAG);
                arcGlow.setStyle(Paint.Style.STROKE);
                arcGlow.setStrokeCap(Paint.Cap.ROUND);
                arcGlow.setStrokeWidth(9f);
                arcGlow.setColor(0x48C084FC);
                c.drawArc(arcRect, startAngle, sweep, false, arcGlow);

                Paint arcPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                arcPaint.setStyle(Paint.Style.STROKE);
                arcPaint.setStrokeCap(Paint.Cap.ROUND);
                arcPaint.setStrokeWidth(4.0f);
                arcPaint.setShader(new LinearGradient(cx, cy - arcR, cx + arcR, cy + arcR,
                    new int[]{PURPLE_BRIGHT, VIOLET, CYAN},
                    new float[]{0f, 0.55f, 1f}, Shader.TileMode.CLAMP));
                c.drawArc(arcRect, startAngle, sweep, false, arcPaint);

                double rad = Math.toRadians(startAngle + sweep);
                float tx = cx + (float) Math.cos(rad) * arcR;
                float ty = cy + (float) Math.sin(rad) * arcR;
                Paint dotHalo = new Paint(Paint.ANTI_ALIAS_FLAG);
                dotHalo.setColor(0x66E879F9);
                c.drawCircle(tx, ty, 7.5f, dotHalo);
                Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
                dot.setColor(Color.parseColor("#F5D0FE"));
                c.drawCircle(tx, ty, 4.2f, dot);

                return bmp;
            }

            public static Bitmap renderWaveform(int w, int h, int bars, float progress, boolean isPlaying, int seed, boolean verticalPalette) {
                Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                float gap = w / (float) (bars * 1.95f + 0.5f);
                float barW = gap * 0.96f;
                float totalW = bars * barW + (bars - 1) * gap;
                float startX = (w - totalW) * 0.5f;
                float cy = h * 0.5f;
                float maxHalf = h * 0.44f;

                Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
                Paint bar = new Paint(Paint.ANTI_ALIAS_FLAG);

                for (int i = 0; i < bars; i++) {
                    float t = bars <= 1 ? 0.5f : i / (float) (bars - 1);
                    float envelope = (float) Math.sin(t * Math.PI);
                    float wave = 0.52f + 0.48f * (float) Math.sin(i * 0.93f + seed * 0.72f);
                    float wave2 = 0.65f + 0.35f * (float) Math.cos(i * 1.71f - seed * 0.44f);
                    float amp = (0.18f + 0.82f * envelope * wave * wave2) * (isPlaying ? 1.0f : 0.48f);
                    float hh = Math.max(barW * 0.7f, maxHalf * amp);
                    float x = startX + i * (barW + gap);
                    RectF rf = new RectF(x, cy - hh, x + barW, cy + hh);
                    float rad = barW * 0.5f;

                    int topColor, bottomColor;
                    if (verticalPalette) {
                        float mix = 1f - Math.abs(t - 0.5f) * 2f;
                        topColor = blendColor(CYAN_BRIGHT, PURPLE_BRIGHT, mix);
                        bottomColor = blendColor(CYAN, VIOLET, mix * 0.85f + 0.15f);
                    } else {
                        topColor = t <= progress ? CYAN_BRIGHT : 0xCC9F7AEA;
                        bottomColor = t <= progress ? VIOLET : 0xAA38BDF8;
                    }

                    RectF grf = new RectF(rf.left - 1.6f, rf.top - 1.8f, rf.right + 1.6f, rf.bottom + 1.8f);
                    glow.setShader(new LinearGradient(x, rf.top, x, rf.bottom, topColor, bottomColor, Shader.TileMode.CLAMP));
                    glow.setAlpha(isPlaying ? 70 : 38);
                    c.drawRoundRect(grf, rad + 1.5f, rad + 1.5f, glow);

                    bar.setShader(new LinearGradient(x, rf.top, x, rf.bottom, topColor, bottomColor, Shader.TileMode.CLAMP));
                    bar.setAlpha(245);
                    c.drawRoundRect(rf, rad, rad, bar);
                }
                return bmp;
            }

            /** Chunky segmented pixel-art equalizer (magenta -> purple -> cyan) for MeloDix Retro. */
            public static Bitmap renderRetroEqualizer(int w, int h, boolean isPlaying, int seed) {
                Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                int cols = 13;
                int maxRows = 6;
                float gapX = 4f;
                float gapY = 2.5f;
                float blockW = (w - gapX * (cols - 1)) / cols;
                float blockH = (h - gapY * (maxRows - 1)) / maxRows;
                Paint p = new Paint();

                for (int i = 0; i < cols; i++) {
                    float t = i / (float) (cols - 1);
                    float wave = isPlaying
                        ? (0.35f + 0.65f * (float) Math.abs(Math.sin(i * 0.78f + seed * 0.85f)))
                        : (0.28f + 0.34f * (float) Math.sin(t * Math.PI));
                    int level = Math.max(1, Math.min(maxRows, Math.round(wave * maxRows)));
                    int col = t < 0.45f
                        ? blendColor(0xFFEC4899, 0xFF8B5CF6, t / 0.45f)
                        : blendColor(0xFF8B5CF6, 0xFF22D3EE, (t - 0.45f) / 0.55f);
                    p.setColor(col);
                    float x = i * (blockW + gapX);
                    for (int r = 0; r < level; r++) {
                        float y = h - (r + 1) * blockH - r * gapY;
                        c.drawRect(x, y, x + blockW, y + blockH, p);
                    }
                }
                return bmp;
            }

            /** Retro golden pixel progress bar with dark outline & golden thumb knob. */
            public static Bitmap renderRetroProgressBar(int w, int h, float progress) {
                Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                float cy = h * 0.5f;
                float trackH = Math.max(5f, h * 0.38f);
                float padX = 9f;
                float p = Math.max(0f, Math.min(1f, progress));
                float thumbX = padX + (w - padX * 2f) * p;

                Paint track = new Paint();
                track.setColor(0xFF312E81);
                c.drawRect(padX, cy - trackH * 0.5f, w - padX, cy + trackH * 0.5f, track);

                Paint fill = new Paint();
                fill.setColor(0xFFFACC15);
                c.drawRect(padX, cy - trackH * 0.5f, thumbX, cy + trackH * 0.5f, fill);

                Paint shine = new Paint();
                shine.setColor(0xFFFEF08A);
                c.drawRect(padX, cy - trackH * 0.5f, thumbX, cy - trackH * 0.5f + 2f, shine);

                Paint out = new Paint(Paint.ANTI_ALIAS_FLAG);
                out.setColor(0xFF070B22);
                c.drawCircle(thumbX, cy, Math.min(h * 0.48f, 9f), out);
                Paint knob = new Paint(Paint.ANTI_ALIAS_FLAG);
                knob.setColor(0xFFFACC15);
                c.drawCircle(thumbX, cy, Math.min(h * 0.36f, 6.8f), knob);
                Paint kHi = new Paint(Paint.ANTI_ALIAS_FLAG);
                kHi.setColor(0xFFFEF08A);
                c.drawCircle(thumbX - 1.5f, cy - 1.5f, 2.4f, kHi);
                return bmp;
            }

            public static Bitmap renderProgressBar(int w, int h, float progress) {
                Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                float cy = h * 0.5f;
                float padX = 8f;
                float trackH = 4.2f;
                float usableW = Math.max(1f, w - padX * 2f);
                float p = Math.max(0f, Math.min(1f, progress));
                float thumbX = padX + usableW * p;

                Paint track = new Paint(Paint.ANTI_ALIAS_FLAG);
                track.setColor(0x45D8D4F2);
                c.drawRoundRect(new RectF(padX, cy - trackH * 0.5f, w - padX, cy + trackH * 0.5f),
                    trackH * 0.5f, trackH * 0.5f, track);

                if (thumbX > padX + 2f) {
                    Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
                    glow.setShader(new LinearGradient(padX, cy, thumbX, cy,
                        new int[]{PURPLE_BRIGHT, VIOLET, CYAN},
                        new float[]{0f, 0.5f, 1f}, Shader.TileMode.CLAMP));
                    glow.setAlpha(90);
                    c.drawRoundRect(new RectF(padX, cy - trackH * 1.1f, thumbX, cy + trackH * 1.1f),
                        trackH, trackH, glow);

                    Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
                    fill.setShader(new LinearGradient(padX, cy, thumbX, cy,
                        new int[]{0xFFE879F9, 0xFF818CF8, 0xFF38BDF8},
                        new float[]{0f, 0.5f, 1f}, Shader.TileMode.CLAMP));
                    c.drawRoundRect(new RectF(padX, cy - trackH * 0.5f, thumbX, cy + trackH * 0.5f),
                        trackH * 0.5f, trackH * 0.5f, fill);
                }

                Paint halo = new Paint(Paint.ANTI_ALIAS_FLAG);
                halo.setColor(0x55C084FC);
                c.drawCircle(thumbX, cy, 8.2f, halo);
                Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
                dot.setColor(Color.WHITE);
                c.drawCircle(thumbX, cy, 4.9f, dot);

                return bmp;
            }

            private static int blendColor(int c1, int c2, float ratio) {
                float t = Math.max(0f, Math.min(1f, ratio));
                int a = Math.round(Color.alpha(c1) + (Color.alpha(c2) - Color.alpha(c1)) * t);
                int r = Math.round(Color.red(c1) + (Color.red(c2) - Color.red(c1)) * t);
                int g = Math.round(Color.green(c1) + (Color.green(c2) - Color.green(c1)) * t);
                int b = Math.round(Color.blue(c1) + (Color.blue(c2) - Color.blue(c1)) * t);
                return Color.argb(a, r, g, b);
            }
        }
        """,
    )

    write_file(
        os.path.join(java_pkg_dir, "MeloDixWidgetUpdater.java"),
        """
        package com.melodix.app;

        import android.app.PendingIntent;
        import android.appwidget.AppWidgetManager;
        import android.content.ComponentName;
        import android.content.Context;
        import android.content.Intent;
        import android.graphics.Bitmap;
        import android.graphics.BitmapFactory;
        import android.os.Handler;
        import android.os.Looper;
        import android.widget.RemoteViews;
        import java.io.InputStream;
        import java.net.HttpURLConnection;
        import java.net.URL;
        import java.util.concurrent.ExecutorService;
        import java.util.concurrent.Executors;
        import org.json.JSONObject;

        public final class MeloDixWidgetUpdater {
            public static final String ACTION_WIDGET_CMD = "com.melodix.app.WIDGET_CMD";
            private static final ExecutorService artPool = Executors.newSingleThreadExecutor();
            private static final Handler mainHandler = new Handler(Looper.getMainLooper());
            private static volatile String fetchingUrl = "";

            private MeloDixWidgetUpdater() {}

            public static void applyJsonPayload(Context ctx, String jsonStr) {
                if (ctx == null || jsonStr == null || jsonStr.isEmpty()) return;
                try {
                    JSONObject obj = new JSONObject(jsonStr);
                    MeloDixWidgetState prev = MeloDixWidgetState.load(ctx);
                    String prevCover = prev.coverUrl;

                    prev.trackId = obj.optString("id", prev.trackId);
                    prev.title = obj.optString("title", "MeloDix");
                    prev.artist = obj.optString("artist", "Toca para reproducir");
                    String nextCover = obj.optString("coverUrl", "");
                    prev.coverUrl = nextCover;
                    prev.durationSec = Math.max(0L, obj.optLong("durationSec", prev.durationSec));
                    prev.positionSec = Math.max(0L, obj.optLong("positionSec", prev.positionSec));
                    prev.isPlaying = obj.optBoolean("isPlaying", prev.isPlaying);
                    prev.isFavorite = obj.optBoolean("isFavorite", prev.isFavorite);
                    if (obj.has("shuffle")) {
                        prev.shuffle = obj.optBoolean("shuffle", prev.shuffle);
                    }
                    prev.repeatMode = obj.optString("repeatMode", prev.repeatMode);
                    prev.save(ctx);

                    if (!nextCover.equals(prevCover)) {
                        if (nextCover.isEmpty()) {
                            MeloDixWidgetState.clearArtwork(ctx);
                        } else if (nextCover.startsWith("http")) {
                            fetchCoverAsync(ctx.getApplicationContext(), nextCover);
                        }
                    } else if (!nextCover.isEmpty() && nextCover.startsWith("http")
                        && MeloDixWidgetState.loadArtwork(ctx, nextCover) == null) {
                        fetchCoverAsync(ctx.getApplicationContext(), nextCover);
                    }

                    updateAll(ctx);
                } catch (Exception ignored) {
                }
            }

            public static void syncFromService(
                Context ctx,
                String title,
                String artist,
                String coverUrl,
                long durationMs,
                long positionMs,
                boolean isPlaying,
                boolean isFavorite,
                boolean shuffle,
                String repeatMode,
                Bitmap artwork
            ) {
                if (ctx == null) return;
                MeloDixWidgetState s = MeloDixWidgetState.load(ctx);
                s.title = (title == null || title.isEmpty()) ? "MeloDix" : title;
                s.artist = (artist == null || artist.isEmpty()) ? "Toca para reproducir" : artist;
                s.coverUrl = coverUrl == null ? "" : coverUrl;
                s.durationSec = Math.max(0L, durationMs / 1000L);
                s.positionSec = Math.max(0L, positionMs / 1000L);
                s.isPlaying = isPlaying;
                s.isFavorite = isFavorite;
                s.shuffle = shuffle;
                s.repeatMode = (repeatMode == null || repeatMode.isEmpty()) ? "off" : repeatMode;
                s.save(ctx);

                if (artwork != null && !s.coverUrl.isEmpty() && MeloDixWidgetState.loadArtwork(ctx, s.coverUrl) == null) {
                    final Context appCtx = ctx.getApplicationContext();
                    final String urlCopy = s.coverUrl;
                    artPool.execute(() -> {
                        MeloDixWidgetState.saveArtwork(appCtx, urlCopy, artwork);
                        mainHandler.post(() -> updateAll(appCtx));
                    });
                    return;
                }
                updateAll(ctx);
            }

            public static void onArtworkLoaded(Context ctx, String url, Bitmap bmp) {
                if (ctx == null || bmp == null) return;
                final Context appCtx = ctx.getApplicationContext();
                artPool.execute(() -> {
                    MeloDixWidgetState.saveArtwork(appCtx, url, bmp);
                    mainHandler.post(() -> updateAll(appCtx));
                });
            }

            private static void fetchCoverAsync(final Context appCtx, final String urlStr) {
                if (urlStr == null || urlStr.isEmpty() || urlStr.equals(fetchingUrl)) return;
                fetchingUrl = urlStr;
                artPool.execute(() -> {
                    try {
                        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
                        conn.setConnectTimeout(4500);
                        conn.setReadTimeout(4500);
                        conn.setInstanceFollowRedirects(true);
                        if (conn.getResponseCode() >= 200 && conn.getResponseCode() < 300) {
                            try (InputStream is = conn.getInputStream()) {
                                Bitmap bmp = BitmapFactory.decodeStream(is);
                                if (bmp != null) {
                                    MeloDixWidgetState.saveArtwork(appCtx, urlStr, bmp);
                                    mainHandler.post(() -> updateAll(appCtx));
                                }
                            }
                        }
                        conn.disconnect();
                    } catch (Exception ignored) {
                    } finally {
                        if (urlStr.equals(fetchingUrl)) fetchingUrl = "";
                    }
                });
            }

            public static void updateAll(Context ctx) {
                if (ctx == null) return;
                Context appCtx = ctx.getApplicationContext();
                AppWidgetManager mgr = AppWidgetManager.getInstance(appCtx);
                MeloDixWidgetState state = MeloDixWidgetState.load(appCtx);
                Bitmap art = MeloDixWidgetState.loadArtwork(appCtx, state.coverUrl);

                updateProvider(appCtx, mgr, MeloDixWidgetStudioProvider.class, 1, state, art);
                updateProvider(appCtx, mgr, MeloDixWidgetVinylProvider.class, 2, state, art);
                updateProvider(appCtx, mgr, MeloDixWidgetWaveProvider.class, 3, state, art);
                updateProvider(appCtx, mgr, MeloDixWidgetRetroProvider.class, 4, state, art);
            }

            public static void updateProvider(
                Context ctx,
                AppWidgetManager mgr,
                Class<?> providerCls,
                int style,
                MeloDixWidgetState state,
                Bitmap art
            ) {
                try {
                    int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, providerCls));
                    if (ids == null || ids.length == 0) return;
                    for (int id : ids) {
                        RemoteViews views;
                        if (style == 1) views = buildStudioViews(ctx, state, art);
                        else if (style == 2) views = buildVinylViews(ctx, state, art);
                        else if (style == 3) views = buildWaveViews(ctx, state, art);
                        else views = buildRetroViews(ctx, state, art);
                        mgr.updateAppWidget(id, views);
                    }
                } catch (Exception ignored) {
                }
            }

            private static PendingIntent openAppIntent(Context ctx, int reqCode) {
                Intent i = new Intent(ctx, MainActivity.class);
                i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                return PendingIntent.getActivity(
                    ctx,
                    reqCode,
                    i,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
            }

            private static PendingIntent cmdIntent(Context ctx, String cmd, int reqCode) {
                Intent i = new Intent(ctx, MeloDixWidgetActionReceiver.class);
                i.setAction(ACTION_WIDGET_CMD);
                i.putExtra("cmd", cmd);
                return PendingIntent.getBroadcast(
                    ctx,
                    reqCode,
                    i,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
            }

            private static int waveSeed(MeloDixWidgetState s) {
                int base = s.isPlaying ? (int) (s.positionSec % 1000L) : 3;
                int titleHash = s.title == null ? 0 : Math.abs(s.title.hashCode() % 17);
                return base + titleHash;
            }

            private static void safeTint(RemoteViews v, int viewId, int color) {
                try {
                    v.setInt(viewId, "setColorFilter", color);
                } catch (Exception ignored) {
                }
            }

            public static RemoteViews buildStudioViews(Context ctx, MeloDixWidgetState s, Bitmap art) {
                RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_melodix_studio);
                float p = s.progressFraction();
                int seed = waveSeed(s);

                v.setImageViewBitmap(R.id.mx_studio_bg, MeloDixWidgetRenderer.getStudioBackground());
                v.setImageViewBitmap(R.id.mx_studio_cover, MeloDixWidgetRenderer.renderRoundedCover(art, 168, true));
                v.setImageViewBitmap(R.id.mx_studio_wave, MeloDixWidgetRenderer.renderWaveform(260, 56, 36, p, s.isPlaying, seed, true));
                v.setImageViewBitmap(R.id.mx_studio_progress, MeloDixWidgetRenderer.renderProgressBar(320, 20, p));

                v.setTextViewText(R.id.mx_studio_title, s.title);
                v.setTextViewText(R.id.mx_studio_artist, s.artist);
                v.setTextViewText(R.id.mx_studio_time_cur, MeloDixWidgetState.formatTime(s.positionSec));
                v.setTextViewText(R.id.mx_studio_time_dur, MeloDixWidgetState.formatTime(s.durationSec));

                v.setImageViewResource(R.id.mx_studio_btn_play, s.isPlaying ? R.drawable.ic_mx_pause : R.drawable.ic_mx_play);
                v.setImageViewResource(R.id.mx_studio_btn_fav, s.isFavorite ? R.drawable.ic_mx_heart_filled : R.drawable.ic_mx_heart_outline);
                v.setImageViewResource(R.id.mx_studio_btn_repeat, "one".equals(s.repeatMode) ? R.drawable.ic_mx_repeat_one : R.drawable.ic_mx_repeat);

                safeTint(v, R.id.mx_studio_btn_shuffle, s.shuffle ? 0xFF38BDF8 : 0xFFD2CFE6);
                safeTint(v, R.id.mx_studio_btn_repeat, "off".equals(s.repeatMode) ? 0xFFD2CFE6 : 0xFF38BDF8);

                PendingIntent openApp = openAppIntent(ctx, 110);
                v.setOnClickPendingIntent(R.id.mx_studio_cover, openApp);
                v.setOnClickPendingIntent(R.id.mx_studio_info_tap, openApp);
                v.setOnClickPendingIntent(R.id.mx_studio_btn_fav, cmdIntent(ctx, "favorite", 111));
                v.setOnClickPendingIntent(R.id.mx_studio_btn_shuffle, cmdIntent(ctx, "shuffle", 112));
                v.setOnClickPendingIntent(R.id.mx_studio_btn_prev, cmdIntent(ctx, "prev", 113));
                v.setOnClickPendingIntent(R.id.mx_studio_btn_play, cmdIntent(ctx, "toggle", 114));
                v.setOnClickPendingIntent(R.id.mx_studio_btn_next, cmdIntent(ctx, "next", 115));
                v.setOnClickPendingIntent(R.id.mx_studio_btn_repeat, cmdIntent(ctx, "repeat", 116));
                return v;
            }

            public static RemoteViews buildVinylViews(Context ctx, MeloDixWidgetState s, Bitmap art) {
                RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_melodix_vinyl);
                float p = s.progressFraction();
                int seed = waveSeed(s);

                v.setImageViewBitmap(R.id.mx_vinyl_bg, MeloDixWidgetRenderer.getVinylBackground());
                v.setImageViewBitmap(R.id.mx_vinyl_disc, MeloDixWidgetRenderer.renderVinylDisc(art, 184, p, s.positionSec, s.isPlaying));
                v.setImageViewBitmap(R.id.mx_vinyl_wave, MeloDixWidgetRenderer.renderWaveform(172, 38, 22, p, s.isPlaying, seed, true));

                v.setTextViewText(R.id.mx_vinyl_title, s.title);
                v.setTextViewText(R.id.mx_vinyl_artist, s.artist);
                v.setImageViewResource(R.id.mx_vinyl_btn_play, s.isPlaying ? R.drawable.ic_mx_pause : R.drawable.ic_mx_play);

                PendingIntent openApp = openAppIntent(ctx, 210);
                v.setOnClickPendingIntent(R.id.mx_vinyl_disc, openApp);
                v.setOnClickPendingIntent(R.id.mx_vinyl_info_tap, openApp);
                v.setOnClickPendingIntent(R.id.mx_vinyl_btn_prev, cmdIntent(ctx, "prev", 211));
                v.setOnClickPendingIntent(R.id.mx_vinyl_btn_play, cmdIntent(ctx, "toggle", 212));
                v.setOnClickPendingIntent(R.id.mx_vinyl_btn_next, cmdIntent(ctx, "next", 213));
                return v;
            }

            public static RemoteViews buildWaveViews(Context ctx, MeloDixWidgetState s, Bitmap art) {
                RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_melodix_wave);
                int seed = waveSeed(s);

                v.setImageViewResource(R.id.mx_wave_bg, R.drawable.mx_widget_wave_glass);
                v.setImageViewBitmap(R.id.mx_wave_cover, MeloDixWidgetRenderer.renderWaveCover(art, 128, s.isPlaying, seed));

                v.setTextViewText(R.id.mx_wave_title, s.title);
                v.setTextViewText(R.id.mx_wave_artist, s.artist);
                v.setImageViewResource(R.id.mx_wave_btn_play, s.isPlaying ? R.drawable.ic_mx_pause : R.drawable.ic_mx_play);

                PendingIntent openApp = openAppIntent(ctx, 310);
                v.setOnClickPendingIntent(R.id.mx_wave_cover, openApp);
                v.setOnClickPendingIntent(R.id.mx_wave_info_tap, openApp);
                v.setOnClickPendingIntent(R.id.mx_wave_btn_play, cmdIntent(ctx, "toggle", 311));
                return v;
            }

            public static RemoteViews buildRetroViews(Context ctx, MeloDixWidgetState s, Bitmap art) {
                RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_melodix_retro);
                float p = s.progressFraction();
                int seed = waveSeed(s);

                v.setImageViewResource(R.id.mx_retro_bg, R.drawable.mx_widget_retro_chassis);
                Bitmap retroCover = MeloDixWidgetRenderer.renderRetroCover(art, 116);
                if (retroCover != null) {
                    v.setImageViewBitmap(R.id.mx_retro_cover, retroCover);
                } else {
                    v.setImageViewResource(R.id.mx_retro_cover, R.drawable.mx_retro_cover_placeholder);
                }
                v.setImageViewBitmap(R.id.mx_retro_eq, MeloDixWidgetRenderer.renderRetroEqualizer(220, 48, s.isPlaying, seed));
                v.setImageViewBitmap(R.id.mx_retro_progress, MeloDixWidgetRenderer.renderRetroProgressBar(320, 22, p));

                v.setTextViewText(R.id.mx_retro_title, s.title);
                v.setTextViewText(R.id.mx_retro_artist, s.artist);
                v.setTextViewText(R.id.mx_retro_time_cur, MeloDixWidgetState.formatTime(s.positionSec));
                v.setTextViewText(R.id.mx_retro_time_dur, MeloDixWidgetState.formatTime(s.durationSec));
                v.setImageViewResource(R.id.mx_retro_btn_play, s.isPlaying ? R.drawable.mx_retro_btn_pause : R.drawable.mx_retro_btn_play);

                PendingIntent openApp = openAppIntent(ctx, 410);
                v.setOnClickPendingIntent(R.id.mx_retro_btn_logo, openApp);
                v.setOnClickPendingIntent(R.id.mx_retro_cover, openApp);
                v.setOnClickPendingIntent(R.id.mx_retro_info_tap, openApp);
                v.setOnClickPendingIntent(R.id.mx_retro_dpad_up, cmdIntent(ctx, "shuffle", 411));
                v.setOnClickPendingIntent(R.id.mx_retro_dpad_left, cmdIntent(ctx, "prev", 412));
                v.setOnClickPendingIntent(R.id.mx_retro_dpad_right, cmdIntent(ctx, "next", 413));
                v.setOnClickPendingIntent(R.id.mx_retro_dpad_down, cmdIntent(ctx, "repeat", 414));
                v.setOnClickPendingIntent(R.id.mx_retro_btn_play, cmdIntent(ctx, "toggle", 415));
                v.setOnClickPendingIntent(R.id.mx_retro_btn_next, cmdIntent(ctx, "next", 416));
                return v;
            }
        }
        """,
    )

    write_file(
        os.path.join(java_pkg_dir, "MeloDixWidgetActionReceiver.java"),
        """
        package com.melodix.app;

        import android.content.BroadcastReceiver;
        import android.content.Context;
        import android.content.Intent;

        public class MeloDixWidgetActionReceiver extends BroadcastReceiver {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (context == null || intent == null) return;
                String cmd = intent.getStringExtra("cmd");
                if (cmd == null || cmd.isEmpty()) return;

                if ("toggle".equals(cmd) && MeloDixMediaService.isServiceRunning()) {
                    try {
                        Intent svc = new Intent(context, MeloDixMediaService.class);
                        svc.setAction(MeloDixMediaService.ACTION_MEDIA_COMMAND);
                        svc.putExtra("cmd", "toggle");
                        context.startService(svc);
                        return;
                    } catch (Exception ignored) {
                    }
                }

                if (MeloDixMediaPlugin.hasActiveListener()) {
                    if ("favorite".equals(cmd) || "shuffle".equals(cmd) || "repeat".equals(cmd)) {
                        MeloDixWidgetState s = MeloDixWidgetState.load(context);
                        if ("favorite".equals(cmd)) s.isFavorite = !s.isFavorite;
                        else if ("shuffle".equals(cmd)) s.shuffle = !s.shuffle;
                        else if ("repeat".equals(cmd)) {
                            if ("off".equals(s.repeatMode)) s.repeatMode = "all";
                            else if ("all".equals(s.repeatMode)) s.repeatMode = "one";
                            else s.repeatMode = "off";
                        }
                        s.save(context);
                        MeloDixWidgetUpdater.updateAll(context);
                    }
                    MeloDixMediaPlugin.emitMediaAction(cmd, 0);
                    return;
                }

                try {
                    Intent launch = new Intent(context, MainActivity.class);
                    launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                    launch.putExtra("melodix_widget_action", cmd);
                    context.startActivity(launch);
                } catch (Exception ignored) {
                }
            }
        }
        """,
    )

    providers = [
        ("MeloDixWidgetStudioProvider", 1),
        ("MeloDixWidgetVinylProvider", 2),
        ("MeloDixWidgetWaveProvider", 3),
        ("MeloDixWidgetRetroProvider", 4),
    ]
    for cls_name, style_id in providers:
        write_file(
            os.path.join(java_pkg_dir, f"{cls_name}.java"),
            f"""
            package com.melodix.app;

            import android.appwidget.AppWidgetManager;
            import android.appwidget.AppWidgetProvider;
            import android.content.Context;
            import android.graphics.Bitmap;

            public class {cls_name} extends AppWidgetProvider {{
                @Override
                public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {{
                    MeloDixWidgetState state = MeloDixWidgetState.load(context);
                    Bitmap art = MeloDixWidgetState.loadArtwork(context, state.coverUrl);
                    MeloDixWidgetUpdater.updateProvider(context, appWidgetManager, {cls_name}.class, {style_id}, state, art);
                }}
            }}
            """,
        )


def patch_manifest(manifest_path: str) -> None:
    if not os.path.exists(manifest_path):
        raise FileNotFoundError(f"AndroidManifest.xml not found at {manifest_path}")

    ET.register_namespace("android", "http://schemas.android.com/apk/res/android")
    tree = ET.parse(manifest_path)
    root = tree.getroot()
    ns = "{http://schemas.android.com/apk/res/android}"
    app_el = root.find("application")
    if app_el is None:
        raise RuntimeError("<application> element missing in AndroidManifest.xml")

    # Remove old Pulso widget receiver if present from previous builds
    for rec in list(app_el.findall("receiver")):
        if rec.get(ns + "name") == ".MeloDixWidgetPulseProvider":
            app_el.remove(rec)

    existing_receivers = {r.get(ns + "name") for r in app_el.findall("receiver")}

    widget_receivers = [
        (".MeloDixWidgetStudioProvider", "@string/mx_widget_studio_label", "@xml/melodix_widget_studio_info"),
        (".MeloDixWidgetVinylProvider", "@string/mx_widget_vinyl_label", "@xml/melodix_widget_vinyl_info"),
        (".MeloDixWidgetWaveProvider", "@string/mx_widget_wave_label", "@xml/melodix_widget_wave_info"),
        (".MeloDixWidgetRetroProvider", "@string/mx_widget_retro_label", "@xml/melodix_widget_retro_info"),
    ]

    for name, label, info_xml in widget_receivers:
        if name in existing_receivers:
            continue
        rec = ET.SubElement(app_el, "receiver")
        rec.set(ns + "name", name)
        rec.set(ns + "label", label)
        rec.set(ns + "exported", "true")

        intent_filter = ET.SubElement(rec, "intent-filter")
        action = ET.SubElement(intent_filter, "action")
        action.set(ns + "name", "android.appwidget.action.APPWIDGET_UPDATE")

        meta = ET.SubElement(rec, "meta-data")
        meta.set(ns + "name", "android.appwidget.provider")
        meta.set(ns + "resource", info_xml)

    if ".MeloDixWidgetActionReceiver" not in existing_receivers:
        act_rec = ET.SubElement(app_el, "receiver")
        act_rec.set(ns + "name", ".MeloDixWidgetActionReceiver")
        act_rec.set(ns + "exported", "false")
        intent_filter = ET.SubElement(act_rec, "intent-filter")
        action = ET.SubElement(intent_filter, "action")
        action.set(ns + "name", "com.melodix.app.WIDGET_CMD")

    tree.write(manifest_path, encoding="utf-8", xml_declaration=True)


def main() -> None:
    android_root = sys.argv[1] if len(sys.argv) > 1 else "android"
    res_dir = os.path.join(android_root, "app", "src", "main", "res")
    java_pkg_dir = os.path.join(android_root, "app", "src", "main", "java", "com", "melodix", "app")
    manifest_path = os.path.join(android_root, "app", "src", "main", "AndroidManifest.xml")

    write_drawable_assets(os.path.join(res_dir, "drawable-nodpi"))
    write_drawables(os.path.join(res_dir, "drawable"))
    write_strings(os.path.join(res_dir, "values"))
    write_widget_info_xml(os.path.join(res_dir, "xml"))
    write_layouts(os.path.join(res_dir, "layout"))
    write_java_classes(java_pkg_dir)
    patch_manifest(manifest_path)

    print("Generated 4 MeloDix Android home-screen widgets (Studio, Vinilo, Onda, Retro) with real picker previews.")


if __name__ == "__main__":
    main()
