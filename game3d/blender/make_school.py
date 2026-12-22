#!/usr/bin/env python3
"""Build the architectural 3D hero model of Volksschule Aspern as a lightweight GLB.

Run headlessly with Blender 5.x:
    blender --background --python game3d/blender/make_school.py

Reads the exact Vienna Open Data building footprints from game3d/public/data/city.json
(the 12 school blocks inside the Volksschule Aspern compound) and writes:
    game3d/public/models/volksschule.glb

Architecture matched to Dec 2026 site photos:
- Historic two-wing Neoclassical complex (east Siegesplatz wing + north 24.5 m of west
  Biberhaufenweg wing): warm limestone-cream plaster (#ddd8cc), stone-grey rusticated plinth
  (#b8b5ad), corner pilasters/quoins, stringcourses, dark walnut-brown timber window frames
  (#3a2a1e), dark slate-grey shallow hipped roofs (#4a4b44) + twin chimneys.
- Low 1-storey front entrance pavilion facing Asperner Heldenplatz corner lawn: projecting
  portico with three tall arched glass-and-dark-walnut doors/windows framed by rusticated
  pilasters, stone parapet with crisp red frieze/sign band, taller 1.5-storey central hall/gym
  behind with semicircular arched clerestory lunettes & stepped classical parapet, subtle
  dark-iron low lawn railing, and a classic dark-green Viennese Litfasssaeule.
- Modern 2000s concrete & glass annex at the south end of the west wing along Biberhaufenweg:
  light-grey architectural concrete box (#b9bbb8) with gentle mono-pitch roof sloping toward
  Biberhaufenweg, full-length ground-floor frosted steel-blue ribbon window band (#7e8f9a)
  with silver-aluminium vertical mullions + dark upper transom, one centered upper-floor
  horizontal slot window, 3-storey full-glass atrium stairwell (#8da6b2 / #c8cdd0) with
  visible interior stairs & overhanging glass entry canopy, and corrugated silver-grey
  metal-clad link bridge (#9aa0a6) back to the historic wing.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
CITY_JSON = ROOT / "game3d" / "public" / "data" / "city.json"
OUT_GLB = ROOT / "game3d" / "public" / "models" / "volksschule.glb"

ANCHOR_X = 1000.0
ANCHOR_Y = 560.0


def is_school(mx: float, my: float, kind: str) -> bool:
    return kind == "school" and 962.0 < mx < 1046.0 and 520.0 < my < 592.0


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(hex_color: int, alpha: float = 1.0) -> tuple[float, float, float, float]:
    r = ((hex_color >> 16) & 0xFF) / 255.0
    g = ((hex_color >> 8) & 0xFF) / 255.0
    b = (hex_color & 0xFF) / 255.0
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), alpha)


def make_material(
    name: str,
    hex_color: int,
    roughness: float = 0.82,
    metallic: float = 0.0,
    alpha: float = 1.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    if not mat.node_tree:
        mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = hex_rgba(hex_color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if alpha < 0.999 and "Alpha" in bsdf.inputs:
            bsdf.inputs["Alpha"].default_value = alpha
    if alpha < 0.999:
        mat.blend_method = "BLEND"
    return mat


def poly_area(pts: list[tuple[float, float]]) -> float:
    n = len(pts)
    return 0.5 * sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))


def point_in_poly(x: float, y: float, pts: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(pts)
    j = n - 1
    for i in range(n):
        xi, yi = pts[i]
        xj, yj = pts[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def add_quad(bm: bmesh.types.BMesh, verts: list[tuple[float, float, float]], mat_idx: int) -> None:
    try:
        vs = [bm.verts.new(v) for v in verts]
        f = bm.faces.new(vs)
        f.material_index = mat_idx
    except ValueError:
        pass


def add_poly(bm: bmesh.types.BMesh, verts: list[tuple[float, float, float]], mat_idx: int) -> None:
    if len(verts) < 3:
        return
    try:
        vs = [bm.verts.new(v) for v in verts]
        f = bm.faces.new(vs)
        f.material_index = mat_idx
    except ValueError:
        pass


def add_box_local(
    bm: bmesh.types.BMesh,
    origin: tuple[float, float, float],
    tx: tuple[float, float],
    ny: tuple[float, float],
    u0: float,
    u1: float,
    d0: float,
    d1: float,
    z0: float,
    z1: float,
    mat_idx: int,
    skip_back: bool = True,
    skip_bottom: bool = False,
    skip_top: bool = False,
) -> None:
    """Box in wall-local coords (u along tangent, d along outward normal, z up), omitting hidden interior faces."""
    ox, oy, oz = origin

    def p(u: float, d: float, z: float) -> tuple[float, float, float]:
        return (ox + tx[0] * u + ny[0] * d, oy + tx[1] * u + ny[1] * d, oz + z)

    p000, p100 = p(u0, d0, z0), p(u1, d0, z0)
    p110, p010 = p(u1, d1, z0), p(u0, d1, z0)
    p001, p101 = p(u0, d0, z1), p(u1, d0, z1)
    p111, p011 = p(u1, d1, z1), p(u0, d1, z1)

    add_quad(bm, [p010, p110, p111, p011], mat_idx)
    if not skip_back:
        add_quad(bm, [p100, p000, p001, p101], mat_idx)
    if not skip_top:
        add_quad(bm, [p001, p101, p111, p011], mat_idx)
    if not skip_bottom:
        add_quad(bm, [p010, p110, p100, p000], mat_idx)
    add_quad(bm, [p110, p100, p101, p111], mat_idx)
    add_quad(bm, [p000, p010, p011, p001], mat_idx)


def add_front_quad(
    bm: bmesh.types.BMesh,
    origin: tuple[float, float, float],
    tx: tuple[float, float],
    ny: tuple[float, float],
    u0: float,
    u1: float,
    d: float,
    z0: float,
    z1: float,
    mat_idx: int,
) -> None:
    ox, oy, oz = origin

    def p(u: float, z: float) -> tuple[float, float, float]:
        return (ox + tx[0] * u + ny[0] * d, oy + tx[1] * u + ny[1] * d, oz + z)

    add_quad(bm, [p(u0, z0), p(u1, z0), p(u1, z1), p(u0, z1)], mat_idx)


def add_wall_prism(bm: bmesh.types.BMesh, pts: list[tuple[float, float]], z0: float, z1: float, mat_wall: int, mat_top: int | None = None) -> None:
    n = len(pts)
    for i in range(n):
        ax, ay = pts[i]
        bx, by = pts[(i + 1) % n]
        if math.hypot(bx - ax, by - ay) < 1e-3:
            continue
        add_quad(bm, [(ax, ay, z0), (bx, by, z0), (bx, by, z1), (ax, ay, z1)], mat_wall)
    if mat_top is not None:
        add_poly(bm, [(x, y, z1) for x, y in pts], mat_top)


def add_moulding(
    bm: bmesh.types.BMesh,
    p: tuple[float, float],
    q: tuple[float, float],
    z0: float,
    h: float,
    out: float,
    mat_idx: int,
    extend: float = 0.0,
    skip_bottom: bool = False,
) -> None:
    dx, dy = q[0] - p[0], q[1] - p[1]
    L = math.hypot(dx, dy)
    if L < 0.15:
        return
    tx = (dx / L, dy / L)
    ny = (dy / L, -dx / L)
    add_box_local(bm, (p[0], p[1], 0.0), tx, ny, -extend, L + extend, -0.02, out, z0, z0 + h, mat_idx, skip_back=True, skip_bottom=skip_bottom)


def add_corner_pilasters(
    bm: bmesh.types.BMesh,
    p: tuple[float, float],
    q: tuple[float, float],
    z0: float,
    z1: float,
    m: dict[str, int],
) -> None:
    """Subtle Neoclassical corner pilasters / quoins on exposed wing corners."""
    dx, dy = q[0] - p[0], q[1] - p[1]
    L = math.hypot(dx, dy)
    if L < 4.5:
        return
    tx = (dx / L, dy / L)
    ny = (dy / L, -dx / L)
    origin = (p[0], p[1], 0.0)
    pw = 0.48
    for u0, u1 in ((0.0, pw), (L - pw, L)):
        add_box_local(bm, origin, tx, ny, u0, u1, 0.0, 0.075, z0, z1, m["trim"], skip_bottom=True)
        # Subtle rusticated quoin courses near base
        for k in range(3):
            zq = z0 + 0.15 + k * 0.62
            if zq + 0.34 < z1:
                add_box_local(bm, origin, tx, ny, u0 - 0.02, u1 + 0.02, 0.0, 0.095, zq, zq + 0.32, m["plinth"], skip_bottom=True)


def add_rect_window(
    bm: bmesh.types.BMesh,
    origin: tuple[float, float, float],
    tx: tuple[float, float],
    ny: tuple[float, float],
    u_mid: float,
    z_bot: float,
    w: float,
    h: float,
    m: dict[str, int],
) -> None:
    """Tall recessed Neoclassical window with dark walnut-brown timber frames (#3a2a1e), sill, and lintel cornice."""
    hw = w * 0.5
    sw = 0.11
    # Projecting stone sill + outer plaster surround + projecting classical lintel cornice
    add_box_local(bm, origin, tx, ny, u_mid - hw - 0.14, u_mid + hw + 0.14, 0.0, 0.13, z_bot - 0.11, z_bot, m["trim"])
    add_box_local(bm, origin, tx, ny, u_mid - hw - sw, u_mid + hw + sw, 0.0, 0.065, z_bot, z_bot + h + sw, m["trim"], skip_bottom=True)
    add_box_local(bm, origin, tx, ny, u_mid - hw - 0.18, u_mid + hw + 0.18, 0.0, 0.16, z_bot + h + sw, z_bot + h + sw + 0.12, m["trim"])
    # Recessed dark walnut outer frame + reflective glass pane
    add_front_quad(bm, origin, tx, ny, u_mid - hw, u_mid + hw, 0.070, z_bot + 0.01, z_bot + h, m["frame"])
    add_front_quad(bm, origin, tx, ny, u_mid - hw + 0.075, u_mid + hw - 0.075, 0.075, z_bot + 0.075, z_bot + h - 0.075, m["glass"])
    # Classic 4-pane dark walnut mullions
    add_front_quad(bm, origin, tx, ny, u_mid - 0.036, u_mid + 0.036, 0.082, z_bot + 0.05, z_bot + h - 0.05, m["frame"])
    z_tr = z_bot + h * 0.67
    add_front_quad(bm, origin, tx, ny, u_mid - hw + 0.05, u_mid + hw - 0.05, 0.082, z_tr - 0.036, z_tr + 0.036, m["frame"])


def add_lunette_window(
    bm: bmesh.types.BMesh,
    origin: tuple[float, float, float],
    tx: tuple[float, float],
    ny: tuple[float, float],
    u_mid: float,
    z_bot: float,
    w: float,
    m: dict[str, int],
) -> None:
    """Semicircular arched clerestory / lunette window on the 1.5-storey central hall/gym."""
    r = w * 0.5
    ox, oy, oz = origin

    def p(u: float, d: float, z: float) -> tuple[float, float, float]:
        return (ox + tx[0] * u + ny[0] * d, oy + tx[1] * u + ny[1] * d, oz + z)

    add_box_local(bm, origin, tx, ny, u_mid - r - 0.15, u_mid + r + 0.15, 0.0, 0.13, z_bot - 0.10, z_bot, m["trim"])
    segs = 8
    sw = 0.11
    for i in range(segs):
        a0 = math.pi * i / segs
        a1 = math.pi * (i + 1) / segs
        c0, s0 = math.cos(a0), math.sin(a0)
        c1, s1 = math.cos(a1), math.sin(a1)
        add_quad(
            bm,
            [
                p(u_mid + c0 * r, 0.08, z_bot + s0 * r),
                p(u_mid + c0 * (r + sw), 0.08, z_bot + s0 * (r + sw)),
                p(u_mid + c1 * (r + sw), 0.08, z_bot + s1 * (r + sw)),
                p(u_mid + c1 * r, 0.08, z_bot + s1 * r),
            ],
            m["trim"],
        )
        add_poly(
            bm,
            [
                p(u_mid, 0.025, z_bot + 0.01),
                p(u_mid + c0 * (r - 0.02), 0.025, z_bot + s0 * (r - 0.02)),
                p(u_mid + c1 * (r - 0.02), 0.025, z_bot + s1 * (r - 0.02)),
            ],
            m["glass"],
        )
    # Radial dark walnut mullions
    for ang in (math.pi * 0.25, math.pi * 0.5, math.pi * 0.75):
        ca, sa = math.cos(ang), math.sin(ang)
        nx_r, nz_r = -sa * 0.028, ca * 0.028
        add_quad(
            bm,
            [
                p(u_mid - nx_r, 0.045, z_bot - nz_r),
                p(u_mid + nx_r, 0.045, z_bot + nz_r),
                p(u_mid + ca * (r - 0.02) + nx_r, 0.045, z_bot + sa * (r - 0.02) + nz_r),
                p(u_mid + ca * (r - 0.02) - nx_r, 0.045, z_bot + sa * (r - 0.02) - nz_r),
            ],
            m["frame"],
        )


def add_arched_bay(
    bm: bmesh.types.BMesh,
    origin: tuple[float, float, float],
    tx: tuple[float, float],
    ny: tuple[float, float],
    u_mid: float,
    z_bot: float,
    w: float,
    h: float,
    m: dict[str, int],
    is_door: bool = False,
) -> None:
    """Tall round-arched glass-and-dark-walnut entrance portal or window with keystone and fanlight."""
    hw = w * 0.5
    r = hw
    z_spring = z_bot + h - r
    if z_spring < z_bot + 0.35:
        z_spring = z_bot + 0.35
        r = max(0.3, h - 0.35)
        hw = r

    ox, oy, oz = origin

    def p(u: float, d: float, z: float) -> tuple[float, float, float]:
        return (ox + tx[0] * u + ny[0] * d, oy + tx[1] * u + ny[1] * d, oz + z)

    if is_door:
        add_box_local(bm, origin, tx, ny, u_mid - hw - 0.24, u_mid + hw + 0.24, 0.0, 0.52, 0.0, 0.16, m["plinth"], skip_bottom=True)
        add_box_local(bm, origin, tx, ny, u_mid - hw - 0.16, u_mid + hw + 0.16, 0.0, 0.30, 0.16, 0.30, m["trim"], skip_bottom=True)
    else:
        add_box_local(bm, origin, tx, ny, u_mid - hw - 0.15, u_mid + hw + 0.15, 0.0, 0.14, z_bot - 0.12, z_bot, m["trim"])

    sw = 0.13
    add_box_local(bm, origin, tx, ny, u_mid - hw - sw, u_mid - hw, 0.0, 0.085, z_bot, z_spring, m["trim"], skip_bottom=True)
    add_box_local(bm, origin, tx, ny, u_mid + hw, u_mid + hw + sw, 0.0, 0.085, z_bot, z_spring, m["trim"], skip_bottom=True)

    segs = 8
    r_out = r + sw
    d_trim = 0.085
    d_glass = 0.024
    for i in range(segs):
        a0 = math.pi * i / segs
        a1 = math.pi * (i + 1) / segs
        c0, s0 = math.cos(a0), math.sin(a0)
        c1, s1 = math.cos(a1), math.sin(a1)
        in0_b, in1_b = p(u_mid + c0 * r, 0.0, z_spring + s0 * r), p(u_mid + c1 * r, 0.0, z_spring + s1 * r)
        in0_f, in1_f = p(u_mid + c0 * r, d_trim, z_spring + s0 * r), p(u_mid + c1 * r, d_trim, z_spring + s1 * r)
        out0_b, out1_b = p(u_mid + c0 * r_out, 0.0, z_spring + s0 * r_out), p(u_mid + c1 * r_out, 0.0, z_spring + s1 * r_out)
        out0_f, out1_f = p(u_mid + c0 * r_out, d_trim, z_spring + s0 * r_out), p(u_mid + c1 * r_out, d_trim, z_spring + s1 * r_out)
        add_quad(bm, [in0_f, out0_f, out1_f, in1_f], m["trim"])
        add_quad(bm, [out0_b, out1_b, out1_f, out0_f], m["trim"])
        add_quad(bm, [in0_f, in1_f, in1_b, in0_b], m["trim"])
        add_poly(
            bm,
            [
                p(u_mid, d_glass, z_spring),
                p(u_mid + c0 * (r - 0.01), d_glass, z_spring + s0 * (r - 0.01)),
                p(u_mid + c1 * (r - 0.01), d_glass, z_spring + s1 * (r - 0.01)),
            ],
            m["glass"],
        )

    add_box_local(bm, origin, tx, ny, u_mid - 0.11, u_mid + 0.11, 0.0, 0.125, z_spring + r - 0.04, z_spring + r + sw + 0.08, m["trim"])
    add_box_local(bm, origin, tx, ny, u_mid - hw, u_mid + hw, 0.02, 0.06, z_spring - 0.045, z_spring + 0.045, m["frame"])
    for ang in (math.pi * 0.33, math.pi * 0.67):
        ca, sa = math.cos(ang), math.sin(ang)
        nx_r, nz_r = -sa * 0.025, ca * 0.025
        add_quad(
            bm,
            [
                p(u_mid - nx_r, 0.042, z_spring - nz_r),
                p(u_mid + nx_r, 0.042, z_spring + nz_r),
                p(u_mid + ca * (r - 0.02) + nx_r, 0.042, z_spring + sa * (r - 0.02) + nz_r),
                p(u_mid + ca * (r - 0.02) - nx_r, 0.042, z_spring + sa * (r - 0.02) - nz_r),
            ],
            m["frame"],
        )

    if is_door:
        z_d0 = z_bot + 0.02
        add_box_local(bm, origin, tx, ny, u_mid - hw + 0.03, u_mid + hw - 0.03, 0.0, 0.042, z_d0, z_spring - 0.04, m["frame"], skip_bottom=True)
        add_box_local(bm, origin, tx, ny, u_mid - 0.04, u_mid + 0.04, 0.03, 0.064, z_d0, z_spring - 0.04, m["frame"], skip_bottom=True)
        z_g0 = z_d0 + (z_spring - z_d0) * 0.28
        z_g1 = z_spring - 0.12
        for side in (-1.0, 1.0):
            ul = u_mid + side * (hw * 0.50)
            lw = hw * 0.36
            add_front_quad(bm, origin, tx, ny, ul - lw, ul + lw, 0.048, z_g0, z_g1, m["glass"])
            add_box_local(bm, origin, tx, ny, u_mid + side * 0.09 - 0.018, u_mid + side * 0.09 + 0.018, 0.042, 0.088, z_d0 + 0.92, z_d0 + 1.18, m["metal"])
    else:
        add_front_quad(bm, origin, tx, ny, u_mid - hw, u_mid + hw, 0.015, z_bot, z_spring, m["frame"])
        add_front_quad(bm, origin, tx, ny, u_mid - hw + 0.075, u_mid + hw - 0.075, d_glass, z_bot + 0.06, z_spring - 0.03, m["glass"])
        add_box_local(bm, origin, tx, ny, u_mid - 0.036, u_mid + 0.036, 0.020, 0.055, z_bot + 0.04, z_spring - 0.03, m["frame"], skip_bottom=True)


def add_hipped_roof(
    bm: bmesh.types.BMesh,
    sx: float,
    sy: float,
    ang_deg: float,
    hl: float,
    hw: float,
    eave_z: float,
    rise: float,
    m: dict[str, int],
    over: float = 0.48,
    add_chimneys: bool = False,
) -> None:
    """Dark slate-grey shallow hipped roof (#4a4b44) with eaves soffit, zinc gutters, raised ridge/hip caps & twin chimneys."""
    cx, cy = sx - ANCHOR_X, sy - ANCHOR_Y
    ang = math.radians(ang_deg)
    ca, sa = math.cos(ang), math.sin(ang)

    def at(u: float, v: float, z: float) -> tuple[float, float, float]:
        return (cx + ca * u - sa * v, cy + sa * u + ca * v, z)

    slope = rise / hw
    A = hl + over
    B = hw + over
    e = eave_z - over * slope
    top = eave_z + rise
    r = max(0.0, hl - hw)

    add_quad(bm, [at(-A, -B, e), at(A, -B, e), at(r, 0.0, top), at(-r, 0.0, top)], m["roof"])
    add_quad(bm, [at(A, B, e), at(-A, B, e), at(-r, 0.0, top), at(r, 0.0, top)], m["roof"])
    add_poly(bm, [at(A, -B, e), at(A, B, e), at(r, 0.0, top)], m["roof"])
    add_poly(bm, [at(-A, B, e), at(-A, -B, e), at(-r, 0.0, top)], m["roof"])

    soffit_z = e - 0.14
    add_quad(bm, [at(-A, B, soffit_z), at(A, B, soffit_z), at(A, -B, soffit_z), at(-A, -B, soffit_z)], m["trim"])
    add_quad(bm, [at(-A, -B, soffit_z), at(A, -B, soffit_z), at(A, -B, e), at(-A, -B, e)], m["trim"])
    add_quad(bm, [at(A, B, soffit_z), at(-A, B, soffit_z), at(-A, B, e), at(A, B, e)], m["trim"])
    add_quad(bm, [at(A, -B, soffit_z), at(A, B, soffit_z), at(A, B, e), at(A, -B, e)], m["trim"])
    add_quad(bm, [at(-A, B, soffit_z), at(-A, -B, soffit_z), at(-A, -B, e), at(-A, B, e)], m["trim"])

    g_off = 0.09
    g_h = 0.11
    for u0, u1, v0, v1 in [
        (-A - g_off, A + g_off, -B - g_off, -B),
        (-A - g_off, A + g_off, B, B + g_off),
        (A, A + g_off, -B, B),
        (-A - g_off, -A, -B, B),
    ]:
        p00, p10, p11, p01 = at(u0, v0, e - g_h), at(u1, v0, e - g_h), at(u1, v1, e - g_h), at(u0, v1, e - g_h)
        q00, q10, q11, q01 = at(u0, v0, e + 0.01), at(u1, v0, e + 0.01), at(u1, v1, e + 0.01), at(u0, v1, e + 0.01)
        add_quad(bm, [p00, p10, q10, q00], m["metal"])
        add_quad(bm, [p11, p01, q01, q11], m["metal"])
        add_quad(bm, [p10, p11, q11, q10], m["metal"])
        add_quad(bm, [p01, p00, q00, q01], m["metal"])
        add_quad(bm, [q00, q10, q11, q01], m["metal"])

    def add_cap(a: tuple[float, float, float], b: tuple[float, float, float], rad: float, mat_idx: int) -> None:
        va, vb = Vector(a), Vector(b)
        d = vb - va
        if d.length < 0.05:
            return
        d.normalize()
        side = d.cross(Vector((0.0, 0.0, 1.0)))
        side = Vector((1.0, 0.0, 0.0)) if side.length < 1e-3 else side.normalized()
        up2 = side.cross(d).normalized()
        la, ra, ta = va - side * rad, va + side * rad, va + up2 * (rad * 1.15)
        lb, rb, tb = vb - side * rad, vb + side * rad, vb + up2 * (rad * 1.15)
        add_quad(bm, [tuple(la), tuple(lb), tuple(tb), tuple(ta)], mat_idx)
        add_quad(bm, [tuple(ta), tuple(tb), tuple(rb), tuple(ra)], mat_idx)

    if r > 0.1:
        add_cap(at(-r, 0.0, top), at(r, 0.0, top), 0.14, m["ridge"])
    for corner, ridge_end in [
        (at(A, -B, e), at(r, 0.0, top)),
        (at(A, B, e), at(r, 0.0, top)),
        (at(-A, -B, e), at(-r, 0.0, top)),
        (at(-A, B, e), at(-r, 0.0, top)),
    ]:
        add_cap(corner, ridge_end, 0.11, m["ridge"])

    if add_chimneys and r > 2.5:
        for u_ch in (-r * 0.55, r * 0.55):
            v_ch = -1.0
            z_base = top - abs(v_ch) * slope - 0.35
            z_top = top + 0.85
            tx = (ca, sa)
            ny = (sa, -ca)
            add_box_local(bm, at(u_ch, v_ch, 0.0), tx, ny, -0.36, 0.36, -0.32, 0.32, z_base, z_top, m["chimney"], skip_back=False, skip_bottom=True)
            add_box_local(bm, at(u_ch, v_ch, 0.0), tx, ny, -0.44, 0.44, -0.40, 0.40, z_top, z_top + 0.11, m["trim"], skip_back=False)


def add_flat_roof_parapet(
    bm: bmesh.types.BMesh,
    pts: list[tuple[float, float]],
    z: float,
    m: dict[str, int],
    mat_deck: int,
    parapet_h: float = 0.32,
    is_edge_exposed=None,
) -> None:
    add_poly(bm, [(x, y, z) for x, y in pts], mat_deck)
    n = len(pts)
    t = 0.24
    for i in range(n):
        p = pts[i]
        q = pts[(i + 1) % n]
        dx, dy = q[0] - p[0], q[1] - p[1]
        L = math.hypot(dx, dy)
        if L < 0.3:
            continue
        tx = (dx / L, dy / L)
        ny = (dy / L, -dx / L)
        if is_edge_exposed and not is_edge_exposed((p[0] + q[0]) * 0.5 + ny[0] * 0.25, (p[1] + q[1]) * 0.5 + ny[1] * 0.25, z + 0.2):
            continue
        add_box_local(bm, (p[0], p[1], 0.0), tx, ny, 0.0, L, -t, 0.02, z, z + parapet_h, m["flat"], skip_back=False, skip_bottom=True)


def add_louver_grille(
    bm: bmesh.types.BMesh,
    origin: tuple[float, float, float],
    tx: tuple[float, float],
    ny: tuple[float, float],
    u0: float,
    u1: float,
    z0: float,
    z1: float,
    m: dict[str, int],
    n_slats: int = 6,
) -> None:
    """Dark-metal louvered ventilation grille with crisp silver surround and horizontal louver blades."""
    add_box_local(bm, origin, tx, ny, u0 - 0.05, u1 + 0.05, 0.0, 0.075, z0 - 0.05, z0, m["alu"])
    add_box_local(bm, origin, tx, ny, u0 - 0.05, u1 + 0.05, 0.0, 0.075, z1, z1 + 0.05, m["alu"])
    add_box_local(bm, origin, tx, ny, u0 - 0.05, u0, 0.0, 0.075, z0, z1, m["alu"])
    add_box_local(bm, origin, tx, ny, u1, u1 + 0.05, 0.0, 0.075, z0, z1, m["alu"])
    add_front_quad(bm, origin, tx, ny, u0, u1, 0.015, z0, z1, m["iron"])
    dz = (z1 - z0) / max(1, n_slats)
    for k in range(n_slats):
        zs = z0 + (k + 0.5) * dz
        add_box_local(bm, origin, tx, ny, u0 + 0.02, u1 - 0.02, 0.018, 0.068, zs - dz * 0.22, zs + dz * 0.22, m["louver"])


def add_modern_annex(bm: bmesh.types.BMesh, m: dict[str, int]) -> None:
    """Modern 2000s concrete & glass school annex running south from historic west wing (965.54, 525.30)
    all the way to the Biberhaufenweg / Benjowskigasse corner (958.85, 493.45) -> (978.21, 484.01).

    Components:
      1. Corrugated silver-grey metal link + 3 m sidewalk gap with low dark-iron railing.
      2. 3-storey full-glass atrium stairwell recessed 0.8 m from Biberhaufenweg with visible interior
         stairs, white/silver-framed double glass entry doors, cantilevered glass canopy, and a
         light-grey/white corrugated-metal rooftop stair/elevator overrun box.
      3. Large continuous light-grey architectural concrete gym box at h = 9.8 m occupying the exact
         Biberhaufenweg / Benjowskigasse corner quadrilateral, with 12-panel frosted ground-floor
         ribbon band + corner louver slot + upper slot on Biberhaufenweg, solid concrete Benjowskigasse
         facade with 2 small upper windows, louver grilles & tall 3-storey vertical glass strip, and
         rooftop mechanical louver bar + safety railing + black steel pergola truss beam.
      4. Clean modern rear/courtyard concrete wing (h = 8.6 m) behind the atrium up to (987.63, 521.50).
    """
    def loc(sx: float, sy: float) -> tuple[float, float]:
        return (sx - ANCHOR_X, sy - ANCHOR_Y)

    def unit_edge(p: tuple[float, float], q: tuple[float, float]) -> tuple[tuple[float, float], tuple[float, float], float]:
        dx, dy = q[0] - p[0], q[1] - p[1]
        L = math.hypot(dx, dy)
        tx = (dx / L, dy / L)
        ny = (dy / L, -dx / L)  # right-hand outward normal for CCW polygons
        return tx, ny, L

    # Exact world -> local corners of the concrete gym box (CCW)
    P_NW = loc(963.60, 516.30)
    P_SW = loc(958.85, 493.45)
    P_SE = loc(978.21, 484.01)
    P_NE = loc(983.50, 506.80)

    # Historic west wing south corners
    H_SW = loc(965.54, 525.30)
    H_SE = loc(976.85, 522.46)

    # Direction from H_SW -> P_NW along Biberhaufenweg (~9.21 m)
    t_gap, out_gap, L_gap = unit_edge(H_SW, P_NW)
    in_gap = (-out_gap[0], -out_gap[1])  # ESE inward toward courtyard

    # Direction along north concrete box wall P_NW -> P_NE
    t_north, _, L_north = unit_edge(P_NW, P_NE)

    # ---- 1. 3-Storey Full-Glass Atrium Stairwell (recessed ~0.8 m from Biberhaufenweg, flush on gym box north face)
    A_NW = (H_SW[0] + t_gap[0] * 3.0 + in_gap[0] * 0.80, H_SW[1] + t_gap[1] * 3.0 + in_gap[1] * 0.80)
    A_SW = (P_NW[0] + t_north[0] * 0.85, P_NW[1] + t_north[1] * 0.85)
    A_SE = (P_NW[0] + t_north[0] * 9.80, P_NW[1] + t_north[1] * 9.80)
    A_NE = (A_NW[0] + (A_SE[0] - A_SW[0]), A_NW[1] + (A_SE[1] - A_SW[1]))
    h_atr = 9.70

    t_aw, out_aw, L_aw = unit_edge(A_NW, A_SW)
    in_aw = (-out_aw[0], -out_aw[1])
    t_an, out_an, L_an = unit_edge(A_NE, A_NW)  # north edge of atrium (facing gap)

    # Atrium floor & flat roof deck + silver-aluminium perimeter fascia
    add_quad(bm, [(A_NW[0], A_NW[1], h_atr), (A_SW[0], A_SW[1], h_atr), (A_SE[0], A_SE[1], h_atr), (A_NE[0], A_NE[1], h_atr)], m["flat"])
    add_box_local(bm, (A_NW[0], A_NW[1], 0.0), t_aw, out_aw, -0.05, L_aw + 0.05, -0.35, 0.10, h_atr - 0.28, h_atr + 0.14, m["alu"], skip_back=False)
    add_box_local(bm, (A_NE[0], A_NE[1], 0.0), t_an, out_an, 0.0, L_an + 0.05, -0.25, 0.08, h_atr - 0.28, h_atr + 0.14, m["alu"], skip_back=False)

    # Interior stairwell core: concrete floor landings & visible zig-zag stair flights inside the glass atrium
    def atr_pt(u_frac: float, d_in: float, z: float) -> tuple[float, float, float]:
        bx = A_NW[0] + (A_SW[0] - A_NW[0]) * u_frac + t_north[0] * d_in
        by = A_NW[1] + (A_SW[1] - A_NW[1]) * u_frac + t_north[1] * d_in
        return (bx, by, z)

    for z_fl in (3.20, 6.45):
        add_quad(bm, [atr_pt(0.10, 1.0, z_fl), atr_pt(0.90, 1.0, z_fl), atr_pt(0.90, 4.4, z_fl), atr_pt(0.10, 4.4, z_fl)], m["concrete"])
        add_quad(bm, [atr_pt(0.10, 4.4, z_fl - 0.20), atr_pt(0.90, 4.4, z_fl - 0.20), atr_pt(0.90, 1.0, z_fl - 0.20), atr_pt(0.10, 1.0, z_fl - 0.20)], m["concrete"])
        add_quad(bm, [atr_pt(0.10, 1.0, z_fl - 0.20), atr_pt(0.90, 1.0, z_fl - 0.20), atr_pt(0.90, 1.0, z_fl), atr_pt(0.10, 1.0, z_fl)], m["concrete"])
    for z0, z1, flip in ((0.08, 3.20, False), (3.20, 6.45, True), (6.45, 9.25, False)):
        fa, fb = (0.16, 0.84) if not flip else (0.84, 0.16)
        add_quad(bm, [atr_pt(fa, 1.4, z0), atr_pt(fb, 1.4, z1), atr_pt(fb, 2.8, z1), atr_pt(fa, 2.8, z0)], m["concrete"])
        add_quad(bm, [atr_pt(fa, 1.4, z0 - 0.22), atr_pt(fb, 1.4, z1 - 0.22), atr_pt(fb, 2.8, z1 - 0.22), atr_pt(fa, 2.8, z0 - 0.22)], m["concrete"])
        add_quad(bm, [atr_pt(fa, 1.35, z0 - 0.16), atr_pt(fb, 1.35, z1 - 0.16), atr_pt(fb, 1.35, z1 + 0.14), atr_pt(fa, 1.35, z0 + 0.14)], m["alu"])

    # Translucent 3-storey glass curtain wall on west street face + exposed north gap face
    add_front_quad(bm, (A_NW[0], A_NW[1], 0.0), t_aw, out_aw, 0.0, L_aw, 0.02, 0.10, h_atr - 0.28, m["glass_atrium"])
    add_front_quad(bm, (A_NE[0], A_NE[1], 0.0), t_an, out_an, L_an - 3.6, L_an, 0.02, 0.10, h_atr - 0.28, m["glass_atrium"])

    # Silver-aluminium curtain-wall mullions & horizontal transoms (west & exposed north return)
    for k in range(6):
        um = L_aw * k / 5.0
        add_box_local(bm, (A_NW[0], A_NW[1], 0.0), t_aw, out_aw, um - 0.042, um + 0.042, -0.04, 0.09, 0.0, h_atr - 0.25, m["alu"], skip_bottom=True)
    for k in range(4):
        um = (L_an - 3.6) + 3.6 * k / 3.0
        add_box_local(bm, (A_NE[0], A_NE[1], 0.0), t_an, out_an, um - 0.04, um + 0.04, -0.04, 0.085, 0.0, h_atr - 0.25, m["alu"], skip_bottom=True)
    for zt in (0.12, 2.55, 3.30, 5.75, 6.55, 8.95):
        add_box_local(bm, (A_NW[0], A_NW[1], 0.0), t_aw, out_aw, 0.0, L_aw, -0.03, 0.085, zt - 0.042, zt + 0.042, m["alu"])
        add_box_local(bm, (A_NE[0], A_NE[1], 0.0), t_an, out_an, L_an - 3.6, L_an, -0.03, 0.08, zt - 0.04, zt + 0.04, m["alu"])

    # Crisp white/silver-framed double glass entry doors at ground level + overhanging glass canopy
    u_dm = L_aw * 0.50
    add_box_local(bm, (A_NW[0], A_NW[1], 0.0), t_aw, out_aw, u_dm - 1.38, u_dm + 1.38, 0.0, 0.10, 0.06, 2.54, m["overrun_white"], skip_bottom=True)
    add_box_local(bm, (A_NW[0], A_NW[1], 0.0), t_aw, out_aw, u_dm - 0.05, u_dm + 0.05, 0.04, 0.12, 0.08, 2.48, m["alu"], skip_bottom=True)
    add_front_quad(bm, (A_NW[0], A_NW[1], 0.0), t_aw, out_aw, u_dm - 1.22, u_dm - 0.10, 0.11, 0.22, 2.38, m["glass"])
    add_front_quad(bm, (A_NW[0], A_NW[1], 0.0), t_aw, out_aw, u_dm + 0.10, u_dm + 1.22, 0.11, 0.22, 2.38, m["glass"])
    # Cantilevered glass entry canopy
    add_box_local(bm, (A_NW[0], A_NW[1], 0.0), t_aw, out_aw, u_dm - 1.85, u_dm + 1.85, 0.0, 1.35, 2.74, 2.82, m["glass_atrium"], skip_back=False)
    add_box_local(bm, (A_NW[0], A_NW[1], 0.0), t_aw, out_aw, u_dm - 1.88, u_dm + 1.88, 1.28, 1.38, 2.72, 2.85, m["alu"], skip_back=False)

    # Light-grey/white corrugated-metal rooftop stair/elevator overrun box (~3.2 m x 4.2 m, rising ~1.7 m above parapet)
    ov_o = atr_pt(0.18, 2.4, 0.0)
    add_box_local(bm, ov_o, t_aw, in_aw, 0.0, 4.2, 0.0, 3.2, h_atr - 0.1, 11.50, m["overrun_white"], skip_back=False, skip_bottom=True)
    add_box_local(bm, ov_o, t_aw, in_aw, -0.06, 4.26, -0.06, 3.26, 11.46, 11.62, m["alu"], skip_back=False)
    for k in range(11):
        ur = 0.20 + 3.80 * k / 10.0
        add_box_local(bm, ov_o, t_aw, in_aw, ur - 0.03, ur + 0.03, -0.06, 0.01, h_atr + 0.05, 11.45, m["alu"])

    # ---- 2. Corrugated Silver-Grey Metal Link + 3 m Sidewalk Gap (recessed ~4 m behind Biberhaufenweg, h = 7.8 m)
    L_p0 = (H_SW[0] + in_gap[0] * 4.0, H_SW[1] + in_gap[1] * 4.0)
    L_p1 = (A_NW[0] + t_north[0] * 3.1, A_NW[1] + t_north[1] * 3.1)
    L_p2 = (A_NE[0], A_NE[1])
    L_p3 = (H_SE[0], H_SE[1])
    link_pts = [L_p0, L_p1, L_p2, L_p3]
    if poly_area(link_pts) < 0:
        link_pts.reverse()
    add_wall_prism(bm, link_pts, 0.0, 7.80, m["corrugated"], mat_top=m["flat"])
    # Vertical corrugated metal ribs + recessed corridor window on the street-facing west side of the link
    t_lk, out_lk, L_lk = unit_edge(L_p0, L_p1)
    for k in range(9):
        ur = 0.15 + (L_lk - 0.30) * k / 8.0
        add_box_local(bm, (L_p0[0], L_p0[1], 0.0), t_lk, out_lk, ur - 0.035, ur + 0.035, 0.0, 0.075, 0.30, 7.68, m["alu"])
    add_box_local(bm, (L_p0[0], L_p0[1], 0.0), t_lk, out_lk, -0.05, L_lk + 0.05, -0.18, 0.09, 7.68, 7.90, m["alu"], skip_back=False)
    add_front_quad(bm, (L_p0[0], L_p0[1], 0.0), t_lk, out_lk, 0.45, max(0.95, L_lk - 0.45), 0.08, 4.15, 5.85, m["glass"])

    # Low dark-iron railing along the 3 m sidewalk gap between historic west wing and glass atrium
    gap_end = (H_SW[0] + t_gap[0] * 3.1, H_SW[1] + t_gap[1] * 3.1)
    t_rl, out_rl, L_rl = unit_edge(H_SW, gap_end)
    add_box_local(bm, (H_SW[0], H_SW[1], 0.0), t_rl, out_rl, 0.0, L_rl, -0.025, 0.025, 0.88, 0.94, m["iron"], skip_back=False)
    add_box_local(bm, (H_SW[0], H_SW[1], 0.0), t_rl, out_rl, 0.0, L_rl, -0.02, 0.02, 0.34, 0.38, m["iron"], skip_back=False)
    for k in range(4):
        up = L_rl * k / 3.0
        add_box_local(bm, (H_SW[0], H_SW[1], 0.0), t_rl, out_rl, up - 0.025, up + 0.025, -0.025, 0.025, 0.0, 0.94, m["iron"], skip_back=False, skip_bottom=True)

    # ---- 3. Large Continuous Light-Grey Architectural Concrete Gym Box (h = 9.8 m, Biberhaufenweg / Benjowskigasse corner)
    box_pts = [P_NW, P_SW, P_SE, P_NE]
    h_box = 9.80
    z_deck = 9.35
    add_wall_prism(bm, box_pts, 0.0, h_box, m["concrete"], mat_top=None)
    # Recessed dark flat roof deck inside parapet walls + crisp silver-aluminium coping rim around all 4 edges
    add_quad(bm, [(x, y, z_deck) for x, y in box_pts], m["flat"])
    for i in range(4):
        p, q = box_pts[i], box_pts[(i + 1) % 4]
        te, ne, Le = unit_edge(p, q)
        # Inner parapet drop down to recessed deck + top silver coping rim
        add_box_local(bm, (p[0], p[1], 0.0), te, ne, 0.0, Le, -0.34, 0.0, z_deck, h_box, m["concrete"], skip_back=False, skip_bottom=True)
        add_box_local(bm, (p[0], p[1], 0.0), te, ne, -0.06, Le + 0.06, -0.38, 0.09, h_box - 0.14, h_box + 0.12, m["alu"], skip_back=False)
        # Ground plinth along street facades (west & south)
        if i in (0, 1):
            add_box_local(bm, (p[0], p[1], 0.0), te, ne, -0.02, Le + 0.02, 0.0, 0.055, 0.0, 0.68, m["plinth"], skip_bottom=True)

    # Rooftop mechanical/pergola dark-grey louver bar set back on top of the flat roof
    t_bw, out_bw, L_bw = unit_edge(P_NW, P_SW)
    in_bw = (-out_bw[0], -out_bw[1])
    t_bs, out_bs, L_bs = unit_edge(P_SW, P_SE)
    in_bs = (-out_bs[0], -out_bs[1])

    bar_o = (P_NW[0] + t_bw[0] * 3.8 + in_bw[0] * 3.2, P_NW[1] + t_bw[1] * 3.8 + in_bw[1] * 3.2, 0.0)
    add_box_local(bm, bar_o, t_bw, in_bw, 0.0, 14.5, 0.0, 2.8, z_deck, 10.55, m["louver"], skip_back=False, skip_bottom=True)
    add_box_local(bm, bar_o, t_bw, in_bw, -0.06, 14.56, -0.06, 2.86, 10.52, 10.66, m["alu"], skip_back=False)
    for k in range(16):
        ul = 0.4 + 13.7 * k / 15.0
        add_box_local(bm, bar_o, t_bw, in_bw, ul - 0.035, ul + 0.035, -0.05, 0.01, z_deck + 0.15, 10.48, m["iron"])

    # Thin dark-steel rooftop safety railing + black steel pergola truss beam near the SE Benjowskigasse edge
    perg_o = (P_SW[0] + t_bs[0] * 11.0 + in_bs[0] * 0.55, P_SW[1] + t_bs[1] * 11.0 + in_bs[1] * 0.55, 0.0)
    L_perg = L_bs - 11.5
    # Safety railing along SE roof edge
    add_box_local(bm, perg_o, t_bs, in_bs, 0.0, L_perg, -0.025, 0.025, h_box + 0.90, h_box + 0.95, m["iron"], skip_back=False)
    add_box_local(bm, perg_o, t_bs, in_bs, 0.0, L_perg, -0.02, 0.02, h_box + 0.45, h_box + 0.49, m["iron"], skip_back=False)
    for k in range(7):
        up = L_perg * k / 6.0
        add_box_local(bm, perg_o, t_bs, in_bs, up - 0.025, up + 0.025, -0.025, 0.025, h_box + 0.05, h_box + 0.95, m["iron"], skip_back=False, skip_bottom=True)
    # Black steel pergola truss beam raised above the SE Benjowskigasse roof edge
    add_box_local(bm, perg_o, t_bs, in_bs, 0.4, L_perg - 0.2, 0.25, 0.42, h_box + 1.55, h_box + 1.72, m["iron"], skip_back=False)
    add_box_local(bm, perg_o, t_bs, in_bs, 0.4, L_perg - 0.2, 0.25, 0.42, h_box + 1.18, h_box + 1.30, m["iron"], skip_back=False)
    for up in (0.6, L_perg * 0.5, L_perg - 0.4):
        add_box_local(bm, perg_o, t_bs, in_bs, up - 0.07, up + 0.07, 0.24, 0.43, z_deck, h_box + 1.72, m["iron"], skip_back=False, skip_bottom=True)
    for k in range(8):
        ur = 0.8 + (L_perg - 1.4) * k / 7.0
        add_box_local(bm, perg_o, t_bs, in_bs, ur - 0.03, ur + 0.03, 0.28, 0.39, h_box + 1.28, h_box + 1.58, m["iron"], skip_back=False)

    # ---- West Facade (Biberhaufenweg, P_NW -> P_SW, ~23.34 m)
    # Full-length ground-floor frosted steel-blue/grey glass ribbon divided into 12 vertical panels + dark upper transom
    rib_u0, rib_u1 = 0.40, L_bw - 0.85
    add_front_quad(bm, (P_NW[0], P_NW[1], 0.0), t_bw, out_bw, rib_u0, rib_u1, 0.038, 0.70, 3.18, m["glass_frosted"])
    add_front_quad(bm, (P_NW[0], P_NW[1], 0.0), t_bw, out_bw, rib_u0, rib_u1, 0.048, 3.18, 3.72, m["glass"])
    for zr in (0.70, 3.18, 3.72):
        add_box_local(bm, (P_NW[0], P_NW[1], 0.0), t_bw, out_bw, rib_u0 - 0.03, rib_u1 + 0.03, 0.0, 0.095, zr - 0.04, zr + 0.04, m["alu"])
    # 12 vertical glass panels -> 13 crisp silver-aluminium mullions
    for k in range(13):
        um = rib_u0 + (rib_u1 - rib_u0) * k / 12.0
        add_box_local(bm, (P_NW[0], P_NW[1], 0.0), t_bw, out_bw, um - 0.032, um + 0.032, 0.0, 0.09, 0.68, 3.74, m["alu"])
    # Subtle vertical dark-louvered corner recess slot right before P_SW
    add_louver_grille(bm, (P_NW[0], P_NW[1], 0.0), t_bw, out_bw, L_bw - 0.70, L_bw - 0.16, 0.72, 3.70, m, n_slats=14)

    # One crisp centered horizontal upper-floor slot window (~7.5 m wide x ~1.15 m tall)
    slot_u0, slot_u1 = L_bw * 0.50 - 3.75, L_bw * 0.50 + 3.75
    slot_z0, slot_z1 = 5.85, 7.00
    add_box_local(bm, (P_NW[0], P_NW[1], 0.0), t_bw, out_bw, slot_u0 - 0.07, slot_u1 + 0.07, 0.0, 0.105, slot_z0 - 0.07, slot_z0, m["alu"])
    add_box_local(bm, (P_NW[0], P_NW[1], 0.0), t_bw, out_bw, slot_u0 - 0.07, slot_u1 + 0.07, 0.0, 0.105, slot_z1, slot_z1 + 0.07, m["alu"])
    add_front_quad(bm, (P_NW[0], P_NW[1], 0.0), t_bw, out_bw, slot_u0, slot_u1, 0.038, slot_z0, slot_z1, m["glass"])
    for k in range(6):
        um = slot_u0 + (slot_u1 - slot_u0) * k / 5.0
        add_box_local(bm, (P_NW[0], P_NW[1], 0.0), t_bw, out_bw, um - 0.028, um + 0.028, 0.0, 0.08, slot_z0, slot_z1, m["alu"])

    # Subtle architectural concrete panel joints across west & south smooth concrete walls
    for zj in (4.80, 7.85):
        add_front_quad(bm, (P_NW[0], P_NW[1], 0.0), t_bw, out_bw, 0.0, L_bw, 0.015, zj - 0.015, zj + 0.015, m["plinth"])
        add_front_quad(bm, (P_SW[0], P_SW[1], 0.0), t_bs, out_bs, 0.0, L_bs, 0.015, zj - 0.015, zj + 0.015, m["plinth"])

    # ---- South Facade (Benjowskigasse, P_SW -> P_SE, ~21.54 m — solid smooth concrete, NO wrapped ribbon!)
    # (a) Two small square upper windows side-by-side near center-left (u ~ 8.5..11.5 m, z ~ 6.2..7.2 m)
    for uc in (9.22, 10.78):
        add_box_local(bm, (P_SW[0], P_SW[1], 0.0), t_bs, out_bs, uc - 0.58, uc + 0.58, 0.0, 0.095, 6.14, 6.20, m["alu"])
        add_box_local(bm, (P_SW[0], P_SW[1], 0.0), t_bs, out_bs, uc - 0.58, uc + 0.58, 0.0, 0.095, 7.22, 7.28, m["alu"])
        add_box_local(bm, (P_SW[0], P_SW[1], 0.0), t_bs, out_bs, uc - 0.58, uc - 0.52, 0.0, 0.095, 6.20, 7.22, m["alu"])
        add_box_local(bm, (P_SW[0], P_SW[1], 0.0), t_bs, out_bs, uc + 0.52, uc + 0.58, 0.0, 0.095, 6.20, 7.22, m["alu"])
        add_front_quad(bm, (P_SW[0], P_SW[1], 0.0), t_bs, out_bs, uc - 0.52, uc + 0.52, 0.04, 6.20, 7.22, m["glass"])

    # (b) One horizontal dark-metal louvered vent grille centered below them (u ~ 8.5..11.5 m, z ~ 3.9..4.6 m)
    add_louver_grille(bm, (P_SW[0], P_SW[1], 0.0), t_bs, out_bs, 8.50, 11.50, 3.90, 4.62, m, n_slats=5)

    # (c) One tall 3-storey vertical stacked glass window strip near east/right end (u ~ 15.2..17.6 m, z ~ 0.8..7.8 m)
    vs_u0, vs_u1 = 15.20, 17.60
    add_front_quad(bm, (P_SW[0], P_SW[1], 0.0), t_bs, out_bs, vs_u0, vs_u1, 0.04, 0.80, 7.80, m["glass"])
    for um in (vs_u0, (vs_u0 + vs_u1) * 0.5, vs_u1):
        add_box_local(bm, (P_SW[0], P_SW[1], 0.0), t_bs, out_bs, um - 0.04, um + 0.04, 0.0, 0.095, 0.78, 7.82, m["alu"])
    for zt in (0.80, 3.12, 5.46, 7.80):
        add_box_local(bm, (P_SW[0], P_SW[1], 0.0), t_bs, out_bs, vs_u0 - 0.04, vs_u1 + 0.04, 0.0, 0.095, zt - 0.04, zt + 0.04, m["alu"])

    # (d) Low horizontal louvered vent grille continuing from tall window strip to SE corner (u ~ 17.6..21.2 m, z ~ 1.0..2.1 m)
    add_louver_grille(bm, (P_SW[0], P_SW[1], 0.0), t_bs, out_bs, 17.66, min(21.20, L_bs - 0.28), 1.00, 2.12, m, n_slats=6)

    # ---- 4. Clean Modern Rear/Courtyard Concrete Wing behind Atrium (h = 8.6 m, connecting P_NE -> (987.63, 521.50))
    R_NE = loc(987.63, 521.50)
    rear_pts = [A_SE, P_NE, R_NE, H_SE, A_NE]
    if poly_area(rear_pts) < 0:
        rear_pts.reverse()
    h_rear = 8.60
    add_wall_prism(bm, rear_pts, 0.0, h_rear, m["concrete"], mat_top=None)
    add_flat_roof_parapet(bm, rear_pts, h_rear - 0.28, m, m["gravel"], parapet_h=0.30)
    # Neat modern courtyard ribbon windows on the exposed east face (P_NE -> R_NE) and north courtyard face (R_NE -> H_SE)
    for wp, wq in ((P_NE, R_NE), (R_NE, H_SE)):
        tw, nw, Lw = unit_edge(wp, wq)
        add_box_local(bm, (wp[0], wp[1], 0.0), tw, nw, -0.04, Lw + 0.04, -0.26, 0.08, h_rear - 0.10, h_rear + 0.10, m["alu"], skip_back=False)
        if Lw > 4.0:
            for z0, z1 in ((1.20, 2.85), (4.65, 6.30)):
                add_front_quad(bm, (wp[0], wp[1], 0.0), tw, nw, 1.2, Lw - 1.2, 0.038, z0, z1, m["glass"])
                add_box_local(bm, (wp[0], wp[1], 0.0), tw, nw, 1.15, Lw - 1.15, 0.0, 0.085, z0 - 0.04, z0, m["alu"])
                add_box_local(bm, (wp[0], wp[1], 0.0), tw, nw, 1.15, Lw - 1.15, 0.0, 0.085, z1, z1 + 0.04, m["alu"])
                n_m = max(3, round((Lw - 2.4) / 2.2) + 1)
                for k in range(n_m):
                    um = 1.2 + (Lw - 2.4) * k / (n_m - 1)
                    add_box_local(bm, (wp[0], wp[1], 0.0), tw, nw, um - 0.03, um + 0.03, 0.0, 0.08, z0, z1, m["alu"])


def build_school_glb() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)

    city = json.loads(CITY_JSON.read_text(encoding="utf-8"))
    blocks: list[dict] = []
    for idx, b in enumerate(city["buildings"]):
        r = b["r"][0]
        n = len(r) // 2
        mx = sum(r[i * 2] for i in range(n)) / n
        my = sum(r[i * 2 + 1] for i in range(n)) / n
        if not is_school(mx, my, b["k"]):
            continue
        pts = [(r[i * 2] - ANCHOR_X, r[i * 2 + 1] - ANCHOR_Y) for i in range(n)]
        if poly_area(pts) < 0:
            pts.reverse()
        blocks.append(
            {
                "idx": idx,
                "h": float(b["h"]),
                "mx": mx,
                "my": my,
                "pts": pts,
                "west_wing": b["h"] > 9.5 and mx < 988.0,
                "wing": b["h"] > 7.8,
                "middle": math.hypot(mx - 1003.0, my - 559.0) < 2.0,
                "annex": math.hypot(mx - 997.4, my - 567.5) < 1.5,
                "porch": math.hypot(mx - 1004.1, my - 570.7) < 1.5 or math.hypot(mx - 991.6, my - 562.9) < 1.5,
            }
        )

    assert len(blocks) == 12, f"Expected 12 school blocks in city.json, found {len(blocks)}"

    mat_specs = [
        ("plaster", 0xDDD8CC, 0.88, 0.0, 1.0),        # Pale warm limestone-cream Neoclassical plaster
        ("trim", 0xECE8DE, 0.80, 0.0, 1.0),           # Classical stone trim, cornices, pilasters
        ("plinth", 0xB8B5AD, 0.90, 0.0, 1.0),         # Darker stone-grey rusticated plinth
        ("roof", 0x4A4B44, 0.78, 0.0, 1.0),           # Dark slate-grey / charcoal shallow hipped roofs
        ("ridge", 0x383934, 0.74, 0.0, 1.0),          # Charcoal slate ridge & hip caps
        ("flat", 0x7A7F82, 0.72, 0.12, 1.0),          # Flat roof coping & membrane
        ("gravel", 0x94918A, 0.92, 0.0, 1.0),         # Flat gravel deck
        ("frame", 0x3A2A1E, 0.56, 0.0, 1.0),          # Dark walnut-brown timber window frames
        ("glass", 0x263542, 0.14, 0.18, 1.0),         # Reflective classroom & arched door glass (Wintermorgen glow!)
        ("frieze_red", 0x9E3B31, 0.68, 0.0, 1.0),     # Crisp Viennese school red frieze / sign band
        ("metal", 0x7C8489, 0.42, 0.62, 1.0),         # Zinc gutters & hardware
        ("chimney", 0xA26856, 0.86, 0.0, 1.0),        # Subtle muted brick/plaster chimneys
        ("concrete", 0xB9BBB8, 0.82, 0.0, 1.0),       # Modern 2000s light-grey architectural concrete
        ("alu", 0xC8CDD0, 0.34, 0.72, 1.0),           # Silver-aluminium curtain-wall mullions & coping
        ("corrugated", 0x9AA0A6, 0.44, 0.60, 1.0),    # Corrugated silver-grey metal-clad link bridge
        ("overrun_white", 0xD9DCE0, 0.50, 0.35, 1.0), # Light-grey/white corrugated rooftop overrun & door frame
        ("louver", 0x464B50, 0.48, 0.52, 1.0),        # Dark-metal louvered vent grilles & rooftop louver bar
        ("iron", 0x2C3135, 0.46, 0.58, 1.0),          # Dark-iron gap railing, rooftop railing & pergola truss
        ("glass_atrium", 0x8DA6B2, 0.12, 0.25, 0.72), # Translucent reflective 3-storey stairwell glass
        ("glass_frosted", 0x7E8F9A, 0.36, 0.12, 1.0), # Frosted steel-blue/grey ground-floor ribbon glass
    ]
    mats = [make_material(name, col, rough, met, alpha) for name, col, rough, met, alpha in mat_specs]
    m = {name: i for i, (name, _, _, _, _) in enumerate(mat_specs)}

    bm = bmesh.new()

    def is_exposed(x: float, y: float, z: float, self_idx: int) -> bool:
        for other in blocks:
            if other["idx"] == self_idx:
                continue
            if other["h"] >= z - 0.15 and point_in_poly(x, y, other["pts"]):
                return False
        return True

    for blk in blocks:
        pts = blk["pts"]
        h = blk["h"]
        wing = blk["wing"]
        middle = blk["middle"]
        annex = blk["annex"]
        porch = blk["porch"]
        n = len(pts)

        add_wall_prism(bm, pts, 0.0, h, m["plaster"], mat_top=None)

        for i in range(n):
            p = pts[i]
            q = pts[(i + 1) % n]
            dx, dy = q[0] - p[0], q[1] - p[1]
            L = math.hypot(dx, dy)
            if L < 0.25:
                continue
            tx = (dx / L, dy / L)
            ny = (dy / L, -dx / L)
            mid_x = (p[0] + q[0]) * 0.5
            mid_y = (p[1] + q[1]) * 0.5

            if is_exposed(mid_x + ny[0] * 0.25, mid_y + ny[1] * 0.25, 0.4, blk["idx"]):
                add_moulding(bm, p, q, 0.0, 0.62, 0.07, m["plinth"], extend=0.04, skip_bottom=True)

            if wing:
                z_belt = 0.62 + (h - 0.62) * 0.50 - 0.10
                if is_exposed(mid_x + ny[0] * 0.25, mid_y + ny[1] * 0.25, z_belt, blk["idx"]):
                    add_moulding(bm, p, q, z_belt, 0.22, 0.13, m["trim"], extend=0.08)
                    add_corner_pilasters(bm, p, q, 0.62, h - 0.34, m)
                if is_exposed(mid_x + ny[0] * 0.25, mid_y + ny[1] * 0.25, h - 0.1, blk["idx"]):
                    add_moulding(bm, p, q, h - 0.36, 0.34, 0.30, m["trim"], extend=0.18)
            elif middle:
                if is_exposed(mid_x + ny[0] * 0.25, mid_y + ny[1] * 0.25, 4.45, blk["idx"]):
                    add_moulding(bm, p, q, 4.38, 0.22, 0.16, m["trim"], extend=0.12)
                if is_exposed(mid_x + ny[0] * 0.25, mid_y + ny[1] * 0.25, h - 0.1, blk["idx"]):
                    add_moulding(bm, p, q, h - 0.34, 0.32, 0.22, m["trim"], extend=0.14)
                    # Stepped classical parapet crest on the long front hall wall facing the junction
                    if L > 12.0 and ny[1] > 0.3:
                        add_box_local(bm, (p[0], p[1], 0.0), tx, ny, L * 0.18, L * 0.82, -0.26, 0.02, h, h + 0.62, m["plaster"], skip_back=False, skip_bottom=True)
                        add_box_local(bm, (p[0], p[1], 0.0), tx, ny, L * 0.16, L * 0.84, -0.30, 0.12, h + 0.58, h + 0.72, m["trim"], skip_back=False)
            elif annex:
                if is_exposed(mid_x + ny[0] * 0.25, mid_y + ny[1] * 0.25, h - 0.1, blk["idx"]):
                    add_moulding(bm, p, q, h - 0.28, 0.26, 0.18, m["trim"], extend=0.10)
                    # Crisp red frieze/sign band on the projecting front entrance portico parapet
                    if L > 6.0 and ny[1] > 0.3:
                        add_box_local(bm, (p[0], p[1], 0.0), tx, ny, 0.25, L - 0.25, 0.0, 0.09, h - 0.68, h - 0.30, m["frieze_red"])
                        add_box_local(bm, (p[0], p[1], 0.0), tx, ny, 0.0, L, -0.24, 0.12, h, h + 0.34, m["trim"], skip_back=False, skip_bottom=True)
            else:
                if is_exposed(mid_x + ny[0] * 0.25, mid_y + ny[1] * 0.25, h - 0.1, blk["idx"]):
                    add_moulding(bm, p, q, h - 0.24, 0.24, 0.14, m["trim"], extend=0.08)

            if L < 2.1:
                continue

            if middle:
                # Semicircular arched clerestory / lunette windows high on the 1.5-storey central hall/gym
                if L > 12.0 and ny[1] > 0.3:
                    for k in range(4):
                        u_mid = L * (0.16 + 0.68 * k / 3.0)
                        add_lunette_window(bm, (p[0], p[1], 0.0), tx, ny, u_mid, 4.72, 2.35, m)
                else:
                    bays = max(1, round(L / 3.4))
                    pitch = L / bays
                    for k in range(bays):
                        u_mid = (k + 0.5) * pitch
                        wx = p[0] + tx[0] * u_mid + ny[0] * 0.45
                        wy = p[1] + tx[1] * u_mid + ny[1] * 0.45
                        if not is_exposed(wx, wy, 2.5, blk["idx"]) or not is_exposed(wx, wy, 1.5, blk["idx"]):
                            continue
                        add_arched_bay(bm, (p[0], p[1], 0.0), tx, ny, u_mid, 0.85, min(2.0, pitch * 0.60), 3.35, m, is_door=False)
            elif annex:
                # Projecting entrance portico: THREE tall arched glass-and-dark-walnut doors/windows framed by rusticated pilasters
                is_front = L > 6.0 and ny[1] > 0.3
                if is_front:
                    bays = 3
                    margin = 0.55
                    span = L - 2 * margin
                    pitch = span / bays
                    # 4 rusticated pilasters flanking and separating the 3 tall arches
                    for k in range(bays + 1):
                        up = margin + k * pitch
                        add_box_local(bm, (p[0], p[1], 0.0), tx, ny, up - 0.22, up + 0.22, 0.0, 0.13, 0.62, h - 0.70, m["trim"], skip_bottom=True)
                    for k in range(bays):
                        u_mid = margin + (k + 0.5) * pitch
                        add_arched_bay(
                            bm,
                            (p[0], p[1], 0.0),
                            tx,
                            ny,
                            u_mid,
                            0.30,
                            min(1.95, pitch * 0.68),
                            3.05,
                            m,
                            is_door=(k == 1),
                        )
                else:
                    bays = max(1, round(L / 3.2))
                    pitch = L / bays
                    for k in range(bays):
                        u_mid = (k + 0.5) * pitch
                        wx = p[0] + tx[0] * u_mid + ny[0] * 0.45
                        wy = p[1] + tx[1] * u_mid + ny[1] * 0.45
                        if not is_exposed(wx, wy, 2.0, blk["idx"]):
                            continue
                        add_arched_bay(bm, (p[0], p[1], 0.0), tx, ny, u_mid, 0.72, min(1.75, pitch * 0.56), 2.65, m, is_door=False)
            elif porch:
                if L > 3.2 and ny[1] > 0.3:
                    u_mid = L * 0.5
                    wx = p[0] + tx[0] * u_mid + ny[0] * 0.45
                    wy = p[1] + tx[1] * u_mid + ny[1] * 0.45
                    if is_exposed(wx, wy, 1.8, blk["idx"]):
                        add_arched_bay(bm, (p[0], p[1], 0.0), tx, ny, u_mid, 0.30, 1.50, 2.45, m, is_door=True)
            elif wing:
                bays = max(1, round(L / 2.95))
                pitch = L / bays
                win_w = min(1.40, pitch * 0.48)
                z_mid = 0.62 + (h - 0.62) * 0.50
                storey_h = (h - 0.62) * 0.50
                win_h = min(2.35, storey_h * 0.58)
                for z_floor in (0.62, z_mid):
                    z_bot = z_floor + storey_h * 0.24
                    for k in range(bays):
                        u_mid = (k + 0.5) * pitch
                        wx = p[0] + tx[0] * u_mid + ny[0] * 0.45
                        wy = p[1] + tx[1] * u_mid + ny[1] * 0.45
                        if not is_exposed(wx, wy, z_bot + win_h * 0.5, blk["idx"]):
                            continue
                        # Avoid placing historic windows behind the corrugated metal link on west wing south end
                        if blk["west_wing"] and (wx + ANCHOR_X) > 968.8 and (wy + ANCHOR_Y) < 525.0 and z_bot < 7.8:
                            continue
                        add_rect_window(bm, (p[0], p[1], 0.0), tx, ny, u_mid, z_bot, win_w, win_h, m)
            else:
                storeys = 2 if h > 6.5 else 1
                bays = max(1, round(L / 3.0))
                pitch = L / bays
                win_w = min(1.30, pitch * 0.48)
                storey_h = (h - 0.60) / storeys
                win_h = min(1.95, storey_h * 0.55)
                if win_h >= 0.9:
                    for s_idx in range(storeys):
                        z_bot = 0.60 + s_idx * storey_h + storey_h * 0.24
                        for k in range(bays):
                            u_mid = (k + 0.5) * pitch
                            wx = p[0] + tx[0] * u_mid + ny[0] * 0.45
                            wy = p[1] + tx[1] * u_mid + ny[1] * 0.45
                            if not is_exposed(wx, wy, z_bot + win_h * 0.5, blk["idx"]):
                                continue
                            add_rect_window(bm, (p[0], p[1], 0.0), tx, ny, u_mid, z_bot, win_w, win_h, m)

        if not wing:
            deck = m["flat"] if (middle or annex) else m["gravel"]
            add_flat_roof_parapet(
                bm,
                pts,
                h,
                m,
                deck,
                parapet_h=0.36 if middle else 0.26,
                is_edge_exposed=lambda ex, ey, ez, idx=blk["idx"]: is_exposed(ex, ey, ez, idx),
            )

    # Dark slate-grey shallow hipped roofs on the full historic 37.2 m west wing & east Siegesplatz wing
    for sx, sy, ang_deg, hl, hw, eave, rise, chim in [
        (975.7, 542.0, 75.9, 18.6, 5.8, 10.3, 2.7, True),
        (982.2, 539.6, -14.1, 5.2, 3.4, 10.28, 1.6, False),
        (1027.1, 576.7, -11.55, 16.0, 5.6, 8.7, 2.5, True),
        (1030.2, 569.2, 78.4, 3.4, 3.5, 8.68, 1.5, False),
    ]:
        add_hipped_roof(bm, sx, sy, ang_deg, hl, hw, eave, rise, m, over=0.46, add_chimneys=chim)

    # Modern 2000s concrete box + 3-storey glass atrium stairwell + corrugated silver link bridge
    add_modern_annex(bm, m)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = False

    mesh = bpy.data.meshes.new("VolksschuleAspernMesh")
    bm.to_mesh(mesh)
    bm.free()

    for mat in mats:
        mesh.materials.append(mat)

    obj = bpy.data.objects.new("VolksschuleAspern", mesh)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)

    OUT_GLB.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_texcoords=False,
        export_normals=True,
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=False,
    )
    size_kb = OUT_GLB.stat().st_size / 1024.0
    print(f"Exported {OUT_GLB.relative_to(ROOT)}: {size_kb:.1f} kB, {len(mesh.vertices)} verts, {len(mesh.polygons)} polys")


if __name__ == "__main__":
    build_school_glb()
