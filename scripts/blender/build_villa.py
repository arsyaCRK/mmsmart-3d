#!/usr/bin/env python3
"""
MiMiSmart 3D v2 — Photorealistic Architectural Villa Generator (Blender 5.3.1)

Builds a 1:1 architecturally validated 2-story modernist villa with:
- Full twilight landscape (no black void below horizon) + 6 garden bollard lights
- Open basement DIN cabinet niche (DIN_ORIGIN = (4.5, -1.30, 1.80))
- Terrace & open recessed infinity pool strictly on left/center (X in [-7.4, +2.0], Z in [+5.0, +9.2])
- Real stairwell cutout in 2nd floor slab (X in [+1.20, +2.60], Z in [-2.55, +2.55])
- Mathematically exact 13-tread staircase with dual sloped steel stringers & parallel glass railing
- Double-height living room with Poly Haven CC0 furniture, recessed bio-fireplace niche, 85" OLED TV
- Real kitchen with recessed stainless sink, curved faucet, 3 sculptural bar stools, tall cabinets below slab
- Warm architectural plaster MiMiPanel wall (X in [+2.8, +5.4], Z = +0.15)
- Real bathroom / wet zone (slate floor, sculptural oval bathtub, vanity, mirror) for WLS4
- Mezzanine with west-wall illuminated bookshelf + open doorway to 2nd floor master bedroom
- Master suite with sculptural soft bed, flush nightstands, mounted sconces, glass wardrobe, Poly Haven armchair
- Automated coordinate & grounding assertions + Draco/WebP GLB export + 3 Cycles verification previews.

Coordinate convention:
  Three.js (Y-up): (x3, y3, z3)
  Blender  (Z-up): (xb = x3, yb = -z3, zb = y3)
  glTF export (export_yup=True) maps Blender (xb, yb, zb) -> Three.js (xb, zb, -yb) = (x3, y3, z3).
"""

import json
import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MANIFEST_PATH = os.path.join(PROJECT_ROOT, "assets-src", "polyhaven", "manifest.json")
GLB_OUT_PATH = os.path.join(PROJECT_ROOT, "public", "models", "villa.glb")
PREVIEW_DIR = os.path.join(PROJECT_ROOT, "assets-src")
HDRI_PATH = os.path.join(PROJECT_ROOT, "public", "hdri", "twilight_ext.hdr")

os.makedirs(os.path.dirname(GLB_OUT_PATH), exist_ok=True)
os.makedirs(PREVIEW_DIR, exist_ok=True)

with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
    MANIFEST = json.load(f)

PH_MODELS = {m["id"]: os.path.join(PROJECT_ROOT, m["gltf_path"]) for m in MANIFEST["models"]}
PH_TEXTURES = {
    t["id"]: {k: os.path.join(PROJECT_ROOT, v["path"]) for k, v in t["maps"].items()}
    for t in MANIFEST["textures"]
}

# ---------------------------------------------------------------------------
# Coordinate Conversion Helpers (Three.js Y-up <-> Blender Z-up)
# ---------------------------------------------------------------------------
def t2b(x: float, y: float, z: float) -> Vector:
    """Convert Three.js (x, y, z) to Blender (x, -z, y)."""
    return Vector((x, -z, y))


def b2t(v: Vector) -> Vector:
    """Convert Blender (xb, yb, zb) to Three.js (xb, zb, -yb)."""
    return Vector((v.x, v.z, -v.y))


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


# ---------------------------------------------------------------------------
# Collections & Hierarchy
# ---------------------------------------------------------------------------
EXPORT_OBJECTS = []
MATERIALS = {}
LOADED_IMAGES = {}


def make_empty_3(name: str, x: float, y: float, z: float, parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(obj)
    obj.empty_display_type = "PLAIN_AXES"
    obj.empty_display_size = 0.25
    obj.location = t2b(x, y, z)
    if parent is not None:
        obj.parent = parent
    EXPORT_OBJECTS.append(obj)
    return obj


def register_obj(obj, parent=None, export=True):
    if obj.name not in bpy.context.scene.collection.objects:
        bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    if export and obj not in EXPORT_OBJECTS:
        EXPORT_OBJECTS.append(obj)
    return obj


# ---------------------------------------------------------------------------
# PBR Materials Builder
# ---------------------------------------------------------------------------
def load_image_cached(path: str, colorspace: str = "sRGB", max_res: int = 1024):
    key = (path, colorspace, max_res)
    if key in LOADED_IMAGES:
        return LOADED_IMAGES[key]
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = colorspace
    w, h = img.size
    if max(w, h) > max_res:
        scale = max_res / float(max(w, h))
        nw = max(64, int(round(w * scale)))
        nh = max(64, int(round(h * scale)))
        img.scale(nw, nh)
    img.pack()
    LOADED_IMAGES[key] = img
    return img


def make_pbr_tex_material(
    name: str,
    tex_id: str,
    uv_scale: float = 1.0,
    tint=(1.0, 1.0, 1.0),
    rough_mult: float = 1.0,
    normal_strength: float = 0.75,
    metallic: float = 0.0,
    diff_res: int = 1024,
    aux_res: int = 768,
):
    if name in MATERIALS:
        return MATERIALS[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = metallic
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (uv_scale, uv_scale, uv_scale)
    nt.links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])

    maps = PH_TEXTURES[tex_id]

    # Diffuse
    tex_diff = nt.nodes.new("ShaderNodeTexImage")
    tex_diff.image = load_image_cached(maps["diffuse"], "sRGB", max_res=diff_res)
    nt.links.new(mapping.outputs["Vector"], tex_diff.inputs["Vector"])

    if tint != (1.0, 1.0, 1.0):
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs["B"].default_value = (tint[0], tint[1], tint[2], 1.0)
        nt.links.new(tex_diff.outputs["Color"], mix.inputs["A"])
        nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    else:
        nt.links.new(tex_diff.outputs["Color"], bsdf.inputs["Base Color"])

    # Roughness
    if "rough" in maps:
        tex_r = nt.nodes.new("ShaderNodeTexImage")
        tex_r.image = load_image_cached(maps["rough"], "Non-Color", max_res=aux_res)
        nt.links.new(mapping.outputs["Vector"], tex_r.inputs["Vector"])
        if abs(rough_mult - 1.0) > 1e-3:
            math_n = nt.nodes.new("ShaderNodeMath")
            math_n.operation = "MULTIPLY"
            math_n.use_clamp = True
            math_n.inputs[1].default_value = rough_mult
            nt.links.new(tex_r.outputs["Color"], math_n.inputs[0])
            nt.links.new(math_n.outputs["Value"], bsdf.inputs["Roughness"])
        else:
            nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

    # Normal (OpenGL nor_gl matches Blender & glTF)
    if "nor_gl" in maps:
        tex_n = nt.nodes.new("ShaderNodeTexImage")
        tex_n.image = load_image_cached(maps["nor_gl"], "Non-Color", max_res=aux_res)
        nt.links.new(mapping.outputs["Vector"], tex_n.inputs["Vector"])
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_strength
        nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    MATERIALS[name] = mat
    return mat


def make_solid_material(
    name: str,
    color=(0.75, 0.75, 0.75),
    roughness: float = 0.5,
    metallic: float = 0.0,
    emission=None,
    emission_strength: float = 0.0,
    alpha: float = 1.0,
    ior: float = 1.45,
):
    if name in MATERIALS:
        return MATERIALS[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (color[0], color[1], color[2], 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["IOR"].default_value = ior
    bsdf.inputs["Alpha"].default_value = alpha
    if emission is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (emission[0], emission[1], emission[2], 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    MATERIALS[name] = mat
    return mat


def build_materials():
    # Textured 1K PBR architectural materials (sRGB albedo carefully balanced >= 0.30 for light walls)
    make_pbr_tex_material(
        "Mat_Parquet_Oak", "herringbone_parquet", uv_scale=0.55,
        tint=(0.95, 0.88, 0.78), rough_mult=0.85, normal_strength=0.65,
        diff_res=1024, aux_res=768,
    )
    make_pbr_tex_material(
        "Mat_Marble_Arch", "marble_01", uv_scale=0.45,
        tint=(0.98, 0.97, 0.95), rough_mult=0.55, normal_strength=0.45,
        diff_res=1024, aux_res=768,
    )
    make_pbr_tex_material(
        "Mat_Plaster_Warm", "plaster_grey_04", uv_scale=0.35,
        tint=(1.0, 0.98, 0.94), rough_mult=0.95, normal_strength=0.40,
        diff_res=1024, aux_res=512,
    )
    make_pbr_tex_material(
        "Mat_Plaster_Concrete", "plaster_grey_04", uv_scale=0.32,
        tint=(0.82, 0.82, 0.80), rough_mult=1.0, normal_strength=0.55,
        diff_res=1024, aux_res=512,
    )
    make_pbr_tex_material(
        "Mat_Plaster_MiMiPanel", "plaster_grey_04", uv_scale=0.45,
        tint=(1.0, 0.97, 0.92), rough_mult=0.90, normal_strength=0.35,
        diff_res=1024, aux_res=512,
    )
    make_pbr_tex_material(
        "Mat_Textile_Cream", "cotton_jersey", uv_scale=1.6,
        tint=(0.94, 0.90, 0.84), rough_mult=1.0, normal_strength=0.55,
        diff_res=768, aux_res=512,
    )
    make_pbr_tex_material(
        "Mat_Textile_Sand", "cotton_jersey", uv_scale=1.4,
        tint=(0.82, 0.76, 0.68), rough_mult=1.0, normal_strength=0.60,
        diff_res=768, aux_res=512,
    )
    make_pbr_tex_material(
        "Mat_Slate_Bathroom", "slate_floor", uv_scale=0.55,
        tint=(1.0, 1.0, 1.0), rough_mult=0.75, normal_strength=0.75,
        diff_res=1024, aux_res=768,
    )

    # Architectural solid PBR materials (linear RGB values)
    make_solid_material("Mat_Travertine_Light", color=(0.56, 0.52, 0.46), roughness=0.68, metallic=0.0)
    make_solid_material("Mat_Travertine_Deck", color=(0.48, 0.44, 0.38), roughness=0.64, metallic=0.0)
    make_solid_material("Mat_Teak_Outdoor", color=(0.28, 0.17, 0.09), roughness=0.52, metallic=0.0)
    make_solid_material("Mat_Oak_Warm", color=(0.34, 0.22, 0.12), roughness=0.42, metallic=0.0)
    make_solid_material("Mat_Walnut_Dark", color=(0.14, 0.09, 0.06), roughness=0.44, metallic=0.0)
    make_solid_material("Mat_Alum_Bronze", color=(0.07, 0.068, 0.065), roughness=0.32, metallic=0.88)
    make_solid_material("Mat_Steel_Charcoal", color=(0.055, 0.058, 0.064), roughness=0.36, metallic=0.86)
    make_solid_material("Mat_Brass_Brushed", color=(0.68, 0.52, 0.26), roughness=0.28, metallic=0.92)
    make_solid_material("Mat_Chrome_Steel", color=(0.76, 0.78, 0.80), roughness=0.16, metallic=0.96)
    make_solid_material("Mat_Cabinet_Matte", color=(0.11, 0.115, 0.125), roughness=0.46, metallic=0.08)
    make_solid_material("Mat_Firebox_Refractory", color=(0.035, 0.036, 0.040), roughness=0.78, metallic=0.15)
    make_solid_material("Mat_Pool_Tile", color=(0.07, 0.16, 0.22), roughness=0.22, metallic=0.04)
    make_solid_material("Mat_Porcelain_White", color=(0.82, 0.81, 0.79), roughness=0.20, metallic=0.0)
    make_solid_material("Mat_Leather_Cognac", color=(0.24, 0.12, 0.06), roughness=0.42, metallic=0.0)
    make_solid_material("Mat_OLED_Screen", color=(0.015, 0.018, 0.025), roughness=0.06, metallic=0.10)
    make_solid_material("Mat_Mirror", color=(0.86, 0.88, 0.90), roughness=0.03, metallic=0.98)

    # Landscape materials (twilight architectural tones — NEVER pure black)
    make_solid_material("Mat_Lawn_Twilight", color=(0.08, 0.13, 0.075), roughness=0.92, metallic=0.0)
    make_solid_material("Mat_Gravel_Light", color=(0.30, 0.29, 0.27), roughness=0.90, metallic=0.0)
    make_solid_material("Mat_Roof_Gravel", color=(0.22, 0.22, 0.21), roughness=0.88, metallic=0.0)

    # Architectural glass (crystal-clear architectural tint, low alpha so interiors stay crisp!)
    make_solid_material("Mat_Glass_Clear", color=(0.42, 0.52, 0.58), roughness=0.04, metallic=0.05, alpha=0.14, ior=1.52)
    make_solid_material("Mat_Glass_Smoked", color=(0.14, 0.16, 0.19), roughness=0.07, metallic=0.08, alpha=0.30, ior=1.52)
    make_solid_material("Mat_Glass_Frosted", color=(0.48, 0.54, 0.58), roughness=0.22, metallic=0.02, alpha=0.24, ior=1.50)

    # Warm emissive architectural accents
    make_solid_material(
        "Mat_LED_Warm", color=(1.0, 0.86, 0.64), roughness=0.2,
        emission=(1.0, 0.80, 0.50), emission_strength=4.5,
    )
    make_solid_material(
        "Mat_Bollard_Glow", color=(1.0, 0.88, 0.68), roughness=0.25,
        emission=(1.0, 0.82, 0.52), emission_strength=6.0,
    )
    make_solid_material(
        "Mat_Book_1", color=(0.52, 0.46, 0.38), roughness=0.72,
    )
    make_solid_material(
        "Mat_Book_2", color=(0.16, 0.22, 0.28), roughness=0.68,
    )
    make_solid_material(
        "Mat_Book_3", color=(0.44, 0.18, 0.14), roughness=0.70,
    )
    make_solid_material(
        "Mat_Book_4", color=(0.74, 0.72, 0.68), roughness=0.65,
    )


# ---------------------------------------------------------------------------
# Procedural Architectural Geometry Helpers (Three.js coordinate inputs)
# ---------------------------------------------------------------------------
def apply_box_uv(mesh, scale: float = 1.0):
    """Assign clean world-scale box projection UVs in meters so PBR maps never stretch."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * scale, co.y * scale
            elif ax >= ay and ax >= az:
                u, v = co.y * scale, co.z * scale
            else:
                u, v = co.x * scale, co.z * scale
            loop[uv_layer].uv = (u, v)
    bm.to_mesh(mesh)
    bm.free()


def add_box_3(
    name: str,
    x0: float, x1: float,
    y0: float, y1: float,
    z0: float, z1: float,
    mat_name: str,
    bevel: float = 0.012,
    bevel_segs: int = 2,
    uv_scale: float = 1.0,
    parent=None,
    smooth: bool = False,
):
    """Create a beveled box spanning [x0..x1] x [y0..y1] x [z0..z1] in Three.js Y-up space."""
    cx = 0.5 * (x0 + x1)
    cy = 0.5 * (y0 + y1)
    cz = 0.5 * (z0 + z1)
    sx = abs(x1 - x0)
    sy = abs(y1 - y0)
    sz = abs(z1 - z0)
    assert sx > 1e-5 and sy > 1e-5 and sz > 1e-5, f"Degenerate box {name}: {(sx, sy, sz)}"

    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    # In Blender: X=sx, Y=sz (Three.js Z), Z=sy (Three.js Y)
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((sx, sz, sy, 1.0)))
    if bevel > 0.0:
        max_b = min(sx, sy, sz) * 0.35
        b = min(bevel, max_b)
        if b > 1e-4:
            bmesh.ops.bevel(
                bm,
                geom=list(bm.edges),
                offset=b,
                offset_type="OFFSET",
                segments=bevel_segs,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
    bm.to_mesh(mesh)
    bm.free()

    apply_box_uv(mesh, scale=uv_scale)
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True

    obj = bpy.data.objects.new(name, mesh)
    obj.location = t2b(cx, cy, cz)
    obj.data.materials.append(MATERIALS[mat_name])
    return register_obj(obj, parent=parent)


def add_cyl_3(
    name: str,
    cx: float, cz: float,
    y0: float, y1: float,
    r_bot: float,
    r_top: float = None,
    segs: int = 24,
    mat_name: str = "Mat_Alum_Bronze",
    bevel: float = 0.0,
    parent=None,
):
    """Vertical cylinder along Three.js Y (Blender Z)."""
    if r_top is None:
        r_top = r_bot
    h = abs(y1 - y0)
    cy = 0.5 * (y0 + y1)
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r_bot,
        radius2=r_top,
        depth=h,
    )
    if bevel > 0.0:
        cap_edges = [e for e in bm.edges if len(e.link_faces) == 2 and abs(e.link_faces[0].normal.z - e.link_faces[1].normal.z) > 0.5]
        if cap_edges:
            bmesh.ops.bevel(
                bm, geom=cap_edges, offset=min(bevel, h * 0.25, min(r_bot, r_top) * 0.35),
                segments=2, profile=0.5, affect="EDGES", clamp_overlap=True,
            )
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    apply_box_uv(mesh, 1.0)

    obj = bpy.data.objects.new(name, mesh)
    obj.location = t2b(cx, cy, cz)
    obj.data.materials.append(MATERIALS[mat_name])
    return register_obj(obj, parent=parent)


def add_prism_3(name: str, verts_3, faces, mat_name: str, bevel: float = 0.006, uv_scale: float = 1.0, parent=None):
    """Create an arbitrary exact 3D mesh from Three.js vertices and face index lists."""
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    bverts = [bm.verts.new(t2b(v[0], v[1], v[2])) for v in verts_3]
    for f in faces:
        bm.faces.new([bverts[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel > 0.0:
        bmesh.ops.bevel(
            bm, geom=list(bm.edges), offset=bevel, offset_type="OFFSET",
            segments=2, profile=0.5, affect="EDGES", clamp_overlap=True,
        )
    bm.to_mesh(mesh)
    bm.free()
    apply_box_uv(mesh, scale=uv_scale)
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(MATERIALS[mat_name])
    return register_obj(obj, parent=parent)


def add_tube_3(name: str, points_3, radius: float, segs: int, mat_name: str, parent=None):
    """Smooth tubular sweep along a 3D polyline in Three.js space (for faucets, rails, pipes)."""
    curve_data = bpy.data.curves.new(name + "_Curve", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.bevel_depth = radius
    curve_data.bevel_resolution = max(2, segs // 4)
    curve_data.use_fill_caps = True
    spline = curve_data.splines.new("POLY")
    spline.points.add(len(points_3) - 1)
    for i, pt in enumerate(points_3):
        bv = t2b(pt[0], pt[1], pt[2])
        spline.points[i].co = (bv.x, bv.y, bv.z, 1.0)
    tmp_obj = bpy.data.objects.new(name + "_Tmp", curve_data)
    bpy.context.scene.collection.objects.link(tmp_obj)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = tmp_obj.evaluated_get(depsgraph)
    mesh = bpy.data.meshes.new_from_object(eval_obj)
    bpy.data.objects.remove(tmp_obj, do_unlink=True)
    bpy.data.curves.remove(curve_data)

    mesh.name = name + "_Mesh"
    for p in mesh.polygons:
        p.use_smooth = True
    apply_box_uv(mesh, 1.0)
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(MATERIALS[mat_name])
    return register_obj(obj, parent=parent)


def add_rounded_rect_3(name: str, cx: float, cz: float, y0: float, y1: float, w: float, d: float, corner_r: float, mat_name: str, uv_scale: float = 1.0, parent=None):
    """Create a horizontally rounded rectangle slab (rugs, cushions, headboards)."""
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    hw, hd = w * 0.5, d * 0.5
    r = min(corner_r, hw * 0.9, hd * 0.9)
    n_arc = 6
    pts = []
    corners = [
        (hw - r, hd - r, 0.0, math.pi * 0.5),
        (-hw + r, hd - r, math.pi * 0.5, math.pi),
        (-hw + r, -hd + r, math.pi, math.pi * 1.5),
        (hw - r, -hd + r, math.pi * 1.5, math.pi * 2.0),
    ]
    for ccx, ccy, a0, a1 in corners:
        for k in range(n_arc + 1):
            a = a0 + (a1 - a0) * (k / n_arc)
            pts.append((ccx + r * math.cos(a), ccy + r * math.sin(a)))
    h = abs(y1 - y0)
    bot_verts = [bm.verts.new((px, py, -h * 0.5)) for px, py in pts]
    top_verts = [bm.verts.new((px, py, h * 0.5)) for px, py in pts]
    bm.faces.new(list(reversed(bot_verts)))
    bm.faces.new(top_verts)
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([bot_verts[i], bot_verts[j], top_verts[j], top_verts[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.bevel(
        bm, geom=list(bm.edges), offset=min(h * 0.35, 0.006),
        segments=2, profile=0.5, affect="EDGES", clamp_overlap=True,
    )
    bm.to_mesh(mesh)
    bm.free()
    apply_box_uv(mesh, uv_scale)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = t2b(cx, 0.5 * (y0 + y1), cz)
    obj.data.materials.append(MATERIALS[mat_name])
    return register_obj(obj, parent=parent)


# ---------------------------------------------------------------------------
# World Bounding Box in Three.js Space
# ---------------------------------------------------------------------------
def get_world_bbox_3(objs):
    """Return (min_vec3, max_vec3) in Three.js Y-up coordinates for an object or list of objects."""
    if not isinstance(objs, (list, tuple)):
        objs = [objs]
    bpy.context.view_layer.update()
    pts = []
    for root in objs:
        stack = [root]
        while stack:
            o = stack.pop()
            if o.type == "MESH" and len(o.data.vertices) > 0:
                mw = o.matrix_world
                for v in o.bound_box:
                    pts.append(b2t(mw @ Vector(v)))
            stack.extend(o.children)
    if not pts:
        return None, None
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx


def get_exact_mesh_y_bounds_3(objs):
    """Exact vertex-level min_y and max_y in Three.js Y-up space (more precise than rotated bbox)."""
    if not isinstance(objs, (list, tuple)):
        objs = [objs]
    bpy.context.view_layer.update()
    ys = []
    for root in objs:
        stack = [root]
        while stack:
            o = stack.pop()
            if o.type == "MESH" and len(o.data.vertices) > 0:
                mw = o.matrix_world
                for v in o.data.vertices:
                    # Blender Z == Three.js Y
                    ys.append((mw @ v.co).z)
            stack.extend(o.children)
    if not ys:
        return None, None
    return min(ys), max(ys)


# ---------------------------------------------------------------------------
# Poly Haven glTF Importer with Caching, Decimation, & Exact Grounding
# ---------------------------------------------------------------------------
PH_TEMPLATE_CACHE = {}


def load_ph_template(model_id: str, decimate_ratio: float = None, max_tex_res: int = 1024):
    """Import a Poly Haven glTF once, optimize mesh & textures, and return template mesh objects."""
    if model_id in PH_TEMPLATE_CACHE:
        return PH_TEMPLATE_CACHE[model_id]

    before = set(bpy.data.objects)
    before_imgs = set(bpy.data.images)
    bpy.ops.import_scene.gltf(filepath=PH_MODELS[model_id])
    bpy.context.view_layer.update()
    new_objs = [o for o in bpy.data.objects if o not in before]
    new_imgs = [im for im in bpy.data.images if im not in before_imgs]

    # Optimize imported images
    for im in new_imgs:
        w, h = im.size
        if max(w, h) > max_tex_res:
            sc = max_tex_res / float(max(w, h))
            im.scale(max(64, int(round(w * sc))), max(64, int(round(h * sc))))
        try:
            im.pack()
        except Exception:
            pass

    mesh_objs = [o for o in new_objs if o.type == "MESH"]
    # Bake world transforms into each mesh so instancing is clean and origin-normalized
    template_entries = []
    # Compute combined world center XY and min Z (Three.js min Y)
    all_verts_w = []
    for o in mesh_objs:
        mw = o.matrix_world
        for v in o.data.vertices:
            all_verts_w.append(mw @ v.co)
    min_x = min(v.x for v in all_verts_w)
    max_x = max(v.x for v in all_verts_w)
    min_y = min(v.y for v in all_verts_w)
    max_y = max(v.y for v in all_verts_w)
    min_z = min(v.z for v in all_verts_w)
    cx = 0.5 * (min_x + max_x)
    cy = 0.5 * (min_y + max_y)

    offset_mat = Matrix.Translation((-cx, -cy, -min_z))

    for idx, o in enumerate(mesh_objs):
        # Optional decimation on heavy meshes (e.g. potted_plant_02 leaves)
        tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
        if decimate_ratio is not None and tris > 8000:
            mod = o.modifiers.new(name="DecimateOpt", type="DECIMATE")
            mod.ratio = decimate_ratio
            mod.use_collapse_triangulate = True
            depsgraph = bpy.context.evaluated_depsgraph_get()
            eval_o = o.evaluated_get(depsgraph)
            new_mesh = bpy.data.meshes.new_from_object(eval_o)
            o.modifiers.remove(mod)
        else:
            new_mesh = o.data.copy()

        new_mesh.name = f"PH_{model_id}_Mesh_{idx}"
        # Bake world transform normalized to center XY and bottom Z=0
        bake_mat = offset_mat @ o.matrix_world
        new_mesh.transform(bake_mat)
        new_mesh.update()
        template_entries.append(new_mesh)

    # Remove raw imported objects (keep our clean normalized template meshes & materials)
    for o in new_objs:
        bpy.data.objects.remove(o, do_unlink=True)

    PH_TEMPLATE_CACHE[model_id] = template_entries
    return template_entries


def place_ph_model(
    model_id: str,
    name: str,
    x3: float,
    y3_ground: float,
    z3: float,
    rot_y_deg: float = 0.0,
    scale: float = 1.0,
    decimate_ratio: float = None,
    max_tex_res: int = 1024,
    hang_from_top: bool = False,
    parent=None,
):
    """Instantiate a Poly Haven model (sharing mesh data across copies!) and ground/hang accurately."""
    templates = load_ph_template(model_id, decimate_ratio=decimate_ratio, max_tex_res=max_tex_res)
    root = make_empty_3(name, x3, y3_ground, z3, parent=parent)
    root.rotation_euler = Euler((0.0, 0.0, math.radians(rot_y_deg)), "XYZ")
    root.scale = (scale, scale, scale)

    for i, mesh in enumerate(templates):
        part_name = f"{name}_Part{i}" if len(templates) > 1 else f"{name}_MeshObj"
        obj = bpy.data.objects.new(part_name, mesh)
        obj.parent = root
        register_obj(obj, parent=root)

    bpy.context.view_layer.update()
    y_min, y_max = get_exact_mesh_y_bounds_3(root)
    if hang_from_top:
        delta_y = y3_ground - y_max
    else:
        delta_y = y3_ground - y_min
    root.location.z += delta_y
    bpy.context.view_layer.update()
    return root


# ---------------------------------------------------------------------------
# SECTION 1: Twilight Architectural Landscape & 6 Garden Bollards
# ---------------------------------------------------------------------------
def build_landscape(root_grp):
    grp = make_empty_3("Landscape", 0, 0, 0, parent=root_grp)

    # Expansive twilight ground plane at Y = -2.40 (underneath basement slab -> NO black void!)
    add_box_3("Landscape_Ground", -36.0, 36.0, -2.85, -2.40, -28.0, 28.0, "Mat_Lawn_Twilight", bevel=0.0, parent=grp)

    # Sunken concrete courtyard right/front of DIN niche so Act 1 & Act 3 are 100% open & bright
    add_box_3("Landscape_DIN_Courtyard", 2.0, 14.5, -2.42, -2.38, 1.5, 13.5, "Mat_Travertine_Light", bevel=0.015, parent=grp)

    # Upper landscaped garden berm on West (-X) and North (-Z) at Y = -0.22 (flush with 1st-floor soffit)
    add_box_3("Landscape_Terrace_West", -36.0, -7.40, -2.40, -0.22, -28.0, 9.20, "Mat_Lawn_Twilight", bevel=0.05, parent=grp)
    add_box_3("Landscape_Terrace_North", -7.40, 36.0, -2.40, -0.22, -28.0, -5.40, "Mat_Lawn_Twilight", bevel=0.05, parent=grp)
    # East garden berm behind/beside right side (starts behind Z=-1.60 so DIN cutaway stays wide open!)
    add_box_3("Landscape_Terrace_East", 7.00, 36.0, -2.40, -0.22, -5.40, -1.60, "Mat_Lawn_Twilight", bevel=0.05, parent=grp)
    # Far east stepped planter berm starting at X=11.5 (well clear of Act 1 & Act 3 cameras)
    add_box_3("Landscape_East_Slope", 14.5, 36.0, -2.40, -1.10, -1.60, 14.0, "Mat_Lawn_Twilight", bevel=0.08, parent=grp)

    # Architectural limestone retaining walls bordering the upper terrace drop-off
    add_box_3("Landscape_Retaining_WestFront", -36.0, -7.40, -2.40, -0.16, 9.10, 9.45, "Mat_Travertine_Light", bevel=0.02, parent=grp)
    add_box_3("Landscape_Retaining_EastRear", 7.00, 14.50, -2.40, -0.16, -1.75, -1.45, "Mat_Travertine_Light", bevel=0.02, parent=grp)
    add_box_3("Landscape_Retaining_EastSide", 14.35, 14.70, -2.40, -1.04, -1.60, 13.8, "Mat_Travertine_Light", bevel=0.02, parent=grp)

    # Architectural travertine garden steps descending from terrace (Z=9.20, Y=0.00) to lower lawn (Z=12.60, Y=-2.40)
    # Placed on far left X in [-7.4, -4.6] so pool infinity weir stays pristine
    n_garden_steps = 10
    for i in range(n_garden_steps):
        sy_top = -0.22 - i * (2.18 / n_garden_steps)
        sy_bot = -2.40
        sz0 = 9.20 + i * 0.34
        sz1 = sz0 + 0.36
        add_box_3(f"Landscape_Step_{i:02d}", -7.40, -4.80, sy_bot, sy_top, sz0, sz1, "Mat_Travertine_Light", bevel=0.012, parent=grp)

    # Travertine garden pathways across the lower lawn (Y = -2.40 .. -2.35)
    add_box_3("Landscape_Pathway_Main", -7.20, 2.20, -2.40, -2.35, 12.40, 14.40, "Mat_Travertine_Light", bevel=0.012, parent=grp)
    add_box_3("Landscape_Pathway_Connect", -1.40, 2.20, -2.40, -2.35, 9.20, 12.40, "Mat_Travertine_Light", bevel=0.012, parent=grp)
    add_box_3("Landscape_Pathway_FrontWalk", -18.0, 24.0, -2.40, -2.35, 14.40, 16.00, "Mat_Travertine_Light", bevel=0.012, parent=grp)
    # Gravel border accents beside pathway
    add_box_3("Landscape_Gravel_Front", -7.40, 2.20, -2.40, -2.37, 9.20, 12.40, "Mat_Gravel_Light", bevel=0.005, parent=grp)
    # Low architectural garden wall along front perimeter (Y = -2.40..-1.88)
    add_box_3("Landscape_LowWall_Left", -20.0, -2.20, -2.40, -1.86, 16.40, 16.75, "Mat_Travertine_Light", bevel=0.018, parent=grp)
    add_box_3("Landscape_LowWall_Right", 3.20, 22.0, -2.40, -1.86, 16.40, 16.75, "Mat_Travertine_Light", bevel=0.018, parent=grp)

    # 6 Clean Architectural Garden Bollards (Zero Z-fighting: stem + recessed glass + outer guard struts + cap)
    bollard_coords = [
        (-7.10, 0.00, 8.85),   # Terrace SW corner
        (-0.15, 0.00, 8.95),   # Terrace pool-lounge corner
        (1.78, 0.00, 8.95),    # Terrace SE corner
        (-5.20, -2.35, 14.15), # Lower pathway west
        (2.45, -2.38, 12.80),  # Courtyard entry
        (8.80, -2.38, 12.80),  # Courtyard east
    ]
    for idx, (bx, by, bz) in enumerate(bollard_coords, start=1):
        b_root = make_empty_3(f"Bollard_{idx}", bx, by, bz, parent=grp)
        # Base flange
        add_cyl_3(f"Bollard_{idx}_Base", bx, bz, by, by + 0.03, 0.075, 0.068, 20, "Mat_Alum_Bronze", bevel=0.004, parent=grp)
        # Lower metallic body (stops strictly at +0.46)
        add_cyl_3(f"Bollard_{idx}_Post", bx, bz, by + 0.03, by + 0.46, 0.056, 0.056, 20, "Mat_Alum_Bronze", bevel=0.004, parent=grp)
        # Recessed frosted glowing lantern (smaller radius r=0.042, strictly between +0.46 and +0.62 -> ZERO overlap!)
        add_cyl_3(f"Bollard_{idx}_Diffuser", bx, bz, by + 0.46, by + 0.62, 0.042, 0.042, 20, "Mat_Bollard_Glow", bevel=0.0, parent=grp)
        # 4 thin vertical outer guard struts around glass at r=0.053
        for k in range(4):
            ang = k * (math.pi * 0.5) + math.pi * 0.25
            sx = bx + 0.052 * math.cos(ang)
            sz = bz + 0.052 * math.sin(ang)
            add_cyl_3(f"Bollard_{idx}_Strut{k}", sx, sz, by + 0.46, by + 0.62, 0.0045, 0.0045, 8, "Mat_Alum_Bronze", parent=grp)
        # Top cap (starts strictly at +0.62)
        add_cyl_3(f"Bollard_{idx}_Cap", bx, bz, by + 0.62, by + 0.67, 0.062, 0.058, 20, "Mat_Alum_Bronze", bevel=0.006, parent=grp)


# ---------------------------------------------------------------------------
# SECTION 2: Core Villa Structure, Basement DIN Niche, 2nd Floor Slab Cutout & Roof
# ---------------------------------------------------------------------------
def build_structure(root_grp):
    grp = make_empty_3("Structure", 0, 0, 0, parent=root_grp)

    # --- A. BASEMENT / PLINTH (Y in [-2.40, -0.22]) ---
    # Left/center solid plinth under living room & stairs
    add_box_3("Plinth_LeftCore", -7.00, 2.20, -2.40, -0.22, -5.40, 5.00, "Mat_Plaster_Concrete", bevel=0.018, uv_scale=0.35, parent=grp)
    # Rear basement mass behind the DIN niche (front face strictly at Z = +1.50!)
    add_box_3("Plinth_RearDIN", 2.20, 7.00, -2.40, -0.22, -5.40, 1.50, "Mat_Plaster_Concrete", bevel=0.015, uv_scale=0.35, parent=grp)

    # Open DIN Cabinet Niche (X in [+2.20, +6.80], Y in [-2.40, -0.22], Z in [+1.50, +5.00])
    add_box_3("DIN_Niche_Floor", 2.15, 7.05, -2.48, -2.40, 1.48, 5.20, "Mat_Plaster_Concrete", bevel=0.012, uv_scale=0.45, parent=grp)
    # Clean warm-light microcement back wall inside niche (front face strictly at Z = +1.52 for crisp shadow reveal)
    add_box_3("DIN_Niche_BackWall", 2.20, 6.80, -2.40, -0.22, 1.48, 1.52, "Mat_Plaster_Warm", bevel=0.008, uv_scale=0.40, parent=grp)
    # Right side wall of DIN niche (X in [6.80, 7.00])
    add_box_3("DIN_Niche_RightWall", 6.80, 7.00, -2.40, -0.22, 1.50, 5.00, "Mat_Plaster_Concrete", bevel=0.015, uv_scale=0.35, parent=grp)
    # Recessed LED cove lighting strip at ceiling of DIN niche
    add_box_3("DIN_Niche_LED", 2.50, 6.50, -0.25, -0.22, 1.68, 1.76, "Mat_LED_Warm", bevel=0.003, parent=grp)
    # Architectural horizontal conduit cable tray along top rear of niche (subtle realism)
    add_box_3("DIN_Cable_Channel", 2.30, 6.70, -0.42, -0.34, 1.52, 1.62, "Mat_Steel_Charcoal", bevel=0.004, parent=grp)
    # Named marker for DIN Cabinet Three.js mount
    make_empty_3("DIN_ORIGIN", 4.50, -1.30, 1.80, parent=grp)

    # --- B. 1ST FLOOR STRUCTURAL SLAB & UNIFIED FINISH FLOOR (Exact Y = 0.000) ---
    # Structural sub-slab Y in [-0.22, -0.02] (plus perimeter curb up to 0.000 under walls)
    add_box_3("Slab_F1_Structure", -7.00, 7.00, -0.22, -0.02, -5.40, 5.00, "Mat_Plaster_Warm", bevel=0.016, uv_scale=0.35, parent=grp)
    # Finish floors: 3 strictly non-overlapping rectangles, ALL top surface at EXACT Y = 0.000!
    # 1) Living + Stair Hall (X in [-6.80, +2.80], Z in [-5.20, +4.95])
    add_box_3("Floor_F1_Parquet_Main", -6.80, 2.80, -0.02, 0.000, -5.20, 4.95, "Mat_Parquet_Oak", bevel=0.003, uv_scale=0.50, parent=grp)
    # 2) Kitchen & MiMiPanel corridor (X in [+2.80, +6.80], Z in [-5.20, +1.40])
    add_box_3("Floor_F1_Parquet_Kitchen", 2.80, 6.80, -0.02, 0.000, -5.20, 1.40, "Mat_Parquet_Oak", bevel=0.003, uv_scale=0.50, parent=grp)
    # 3) Bathroom / Wet Zone Slate Floor (X in [+2.80, +6.80], Z in [+1.40, +4.95])
    add_box_3("Bathroom_Floor", 2.80, 6.80, -0.02, 0.000, 1.40, 4.95, "Mat_Slate_Bathroom", bevel=0.003, uv_scale=0.55, parent=grp)
    # Brushed brass floor transition strips along the parquet/slate seam (no Z-fighting: tiny 1.5 mm crown)
    add_box_3("Floor_Transition_Brass_Z", 2.80, 6.80, -0.002, 0.002, 1.392, 1.408, "Mat_Brass_Brushed", bevel=0.001, parent=grp)
    add_box_3("Floor_Transition_Brass_X", 2.792, 2.808, -0.002, 0.002, 1.40, 4.95, "Mat_Brass_Brushed", bevel=0.001, parent=grp)

    # --- C. EXTERIOR PERIMETER WALLS (Start cleanly at Y = -0.02 atop Slab_F1_Structure -> ZERO coplanar Z-fighting!) ---
    # North / Rear Wall (Z in [-5.40, -5.20], full width, Y in [-0.02, 6.35])
    add_box_3("Wall_North_Full", -7.00, 7.00, -0.02, 6.35, -5.40, -5.20, "Mat_Plaster_Warm", bevel=0.015, uv_scale=0.35, parent=grp)

    # West Wall (X in [-7.00, -6.80]): solid back portion Z in [-5.40, -2.55], panoramic window Z in [-2.55, +4.75], front pier Z in [+4.75, +5.00]
    add_box_3("Wall_West_Rear", -7.00, -6.80, -0.02, 6.35, -5.20, -2.55, "Mat_Plaster_Warm", bevel=0.015, uv_scale=0.35, parent=grp)
    add_box_3("Wall_West_FrontPier", -7.00, -6.72, -0.02, 6.35, 4.75, 5.00, "Mat_Plaster_Warm", bevel=0.015, uv_scale=0.35, parent=grp)
    # West Panoramic Double-Height Window Frame & Glazing (Z in [-2.55, +4.75], Y in [0.00, 6.35])
    add_box_3("Win_West_Sill", -6.96, -6.78, -0.02, 0.06, -2.55, 4.75, "Mat_Alum_Bronze", bevel=0.005, parent=grp)
    add_box_3("Win_West_Head", -6.96, -6.78, 6.27, 6.35, -2.55, 4.75, "Mat_Alum_Bronze", bevel=0.005, parent=grp)
    for wz in (-2.52, -0.70, 1.12, 2.94, 4.72):
        add_box_3(f"Win_West_Mullion_{wz:.2f}", -6.95, -6.80, 0.06, 6.27, wz - 0.03, wz + 0.03, "Mat_Alum_Bronze", bevel=0.004, parent=grp)
    # Horizontal transom at 2nd floor line
    add_box_3("Win_West_Transom", -6.94, -6.81, 3.28, 3.36, -2.55, 4.75, "Mat_Alum_Bronze", bevel=0.004, parent=grp)
    # Clear glazing panels
    add_box_3("Win_West_Glass", -6.89, -6.87, 0.06, 6.27, -2.50, 4.70, "Mat_Glass_Clear", bevel=0.0, parent=grp)

    # East Wall (X in [+6.80, +7.00]):
    # Solid lower kitchen & rear portion Z in [-5.20, +2.00], Y in [-0.02, 6.35] (backs Kitchen + Master Wardrobe!)
    add_box_3("Wall_East_North", 6.80, 7.00, -0.02, 6.35, -5.20, 2.00, "Mat_Plaster_Warm", bevel=0.015, uv_scale=0.35, parent=grp)
    # East wall around bathroom frosted window (Z in [2.00, 4.40], window Y in [1.15, 2.85]) & Master bedroom window (Y in [4.20, 6.00])
    add_box_3("Wall_East_BelowBathWin", 6.80, 7.00, -0.02, 1.15, 2.00, 4.40, "Mat_Plaster_Warm", bevel=0.012, uv_scale=0.35, parent=grp)
    add_box_3("Wall_East_MidBand", 6.80, 7.00, 2.85, 4.20, 2.00, 4.40, "Mat_Plaster_Warm", bevel=0.012, uv_scale=0.35, parent=grp)
    add_box_3("Wall_East_TopBand", 6.80, 7.00, 6.00, 6.35, 2.00, 4.40, "Mat_Plaster_Warm", bevel=0.012, uv_scale=0.35, parent=grp)
    add_box_3("Wall_East_FrontPier", 6.72, 7.00, -0.02, 6.35, 4.40, 5.00, "Mat_Plaster_Warm", bevel=0.015, uv_scale=0.35, parent=grp)
    # East Bathroom Frosted Window Frame & Glass
    add_box_3("Win_East_Bath_Frame_B", 6.82, 6.98, 1.15, 1.20, 2.00, 4.40, "Mat_Alum_Bronze", bevel=0.004, parent=grp)
    add_box_3("Win_East_Bath_Frame_T", 6.82, 6.98, 2.80, 2.85, 2.00, 4.40, "Mat_Alum_Bronze", bevel=0.004, parent=grp)
    add_box_3("Win_East_Bath_Glass", 6.89, 6.91, 1.20, 2.80, 2.02, 4.38, "Mat_Glass_Frosted", bevel=0.0, parent=grp)
    # East Master Bedroom Panorama Window Frame & Glass
    add_box_3("Win_East_Bed_Frame_B", 6.82, 6.98, 4.20, 4.25, 2.00, 4.40, "Mat_Alum_Bronze", bevel=0.004, parent=grp)
    add_box_3("Win_East_Bed_Frame_T", 6.82, 6.98, 5.95, 6.00, 2.00, 4.40, "Mat_Alum_Bronze", bevel=0.004, parent=grp)
    add_box_3("Win_East_Bed_Mullion", 6.83, 6.97, 4.25, 5.95, 3.17, 3.23, "Mat_Alum_Bronze", bevel=0.004, parent=grp)
    add_box_3("Win_East_Bed_Glass", 6.89, 6.91, 4.25, 5.95, 2.02, 4.38, "Mat_Glass_Clear", bevel=0.0, parent=grp)

    # --- D. FRONT / SOUTH CUTAWAY FACADE FRAMING (Z = +4.92) ---
    # Slim architectural bronze tracks & structural mullions framing the open cutaway view
    add_box_3("Facade_South_BottomTrack", -6.72, 6.72, 0.00, 0.028, 4.90, 4.99, "Mat_Alum_Bronze", bevel=0.003, parent=grp)
    add_box_3("Facade_South_TopHeader", -6.72, 6.72, 6.26, 6.35, 4.88, 5.00, "Mat_Alum_Bronze", bevel=0.006, parent=grp)
    # Slender vertical facade mullions framing living room / stair / master suite bays
    for fx in (1.18, 2.66):
        add_box_3(f"Facade_South_Column_{fx:.2f}", fx - 0.045, fx + 0.045, 0.00, 6.26, 4.89, 4.99, "Mat_Alum_Bronze", bevel=0.006, parent=grp)
    # Slid-open stacked terrace glass door panel tucked neatly on far left X in [-6.70, -5.40] (keeps Living Room 100% open!)
    add_box_3("Facade_SlidingDoor_FrameL", -6.70, -6.64, 0.028, 3.20, 4.91, 4.97, "Mat_Alum_Bronze", bevel=0.003, parent=grp)
    add_box_3("Facade_SlidingDoor_FrameR", -5.46, -5.40, 0.028, 3.20, 4.91, 4.97, "Mat_Alum_Bronze", bevel=0.003, parent=grp)
    add_box_3("Facade_SlidingDoor_FrameT", -6.70, -5.40, 3.14, 3.20, 4.91, 4.97, "Mat_Alum_Bronze", bevel=0.003, parent=grp)
    add_box_3("Facade_SlidingDoor_Glass", -6.64, -5.46, 0.028, 3.14, 4.935, 4.95, "Mat_Glass_Clear", bevel=0.0, parent=grp)
    # 2nd Floor Master Suite front Juliet glass railing (Z = +4.90, Y in [3.45, 4.45])
    add_box_3("Facade_F2_JulietGlass", 2.72, 6.72, 3.45, 4.42, 4.91, 4.93, "Mat_Glass_Clear", bevel=0.0, parent=grp)
    add_box_3("Facade_F2_JulietRail", 2.72, 6.72, 4.42, 4.47, 4.89, 4.95, "Mat_Oak_Warm", bevel=0.006, parent=grp)

    # --- E. 2ND FLOOR SLAB WITH TRUE STAIRWELL CUTOUT (Y in [3.20, 3.450], finish top = 3.450) ---
    # Stairwell opening: X in [+1.20, +2.60], Z in [-2.55, +2.55] -> 100% CUT OUT!
    # Double-height void: X in [-6.80, +1.20], Z in [-2.55, +4.95] -> 100% OPEN!
    # Piece 1: Mezzanine + Upper Stair Landing (X in [-6.80, +2.60], Z in [-5.20, -2.55])
    add_box_3("Slab_F2_Mezz_Struct", -6.80, 2.60, 3.20, 3.43, -5.20, -2.55, "Mat_Plaster_Warm", bevel=0.014, uv_scale=0.35, parent=grp)
    add_box_3("Floor_F2_Mezz_Parquet", -6.80, 2.60, 3.43, 3.450, -5.20, -2.55, "Mat_Parquet_Oak", bevel=0.003, uv_scale=0.50, parent=grp)
    # Oak trim fascia along mezzanine & stair landing lip
    add_box_3("Slab_F2_Mezz_EdgeTrim", -6.80, 2.60, 3.20, 3.450, -2.58, -2.54, "Mat_Oak_Warm", bevel=0.006, parent=grp)

    # Piece 2: South Stairwell Gallery Apron (X in [+1.20, +2.60], Z in [+2.55, +4.95])
    add_box_3("Slab_F2_SouthApron_Struct", 1.20, 2.60, 3.20, 3.43, 2.55, 4.95, "Mat_Plaster_Warm", bevel=0.014, uv_scale=0.35, parent=grp)
    add_box_3("Floor_F2_SouthApron_Parquet", 1.20, 2.60, 3.43, 3.450, 2.55, 4.95, "Mat_Parquet_Oak", bevel=0.003, uv_scale=0.50, parent=grp)

    # Piece 3: Master Bedroom Floor Slab (X in [+2.60, +6.80], Z in [-5.20, +4.95])
    add_box_3("Slab_F2_Master_Struct", 2.60, 6.80, 3.20, 3.43, -5.20, 4.95, "Mat_Plaster_Warm", bevel=0.014, uv_scale=0.35, parent=grp)
    add_box_3("Floor_F2_Master_Parquet", 2.60, 6.80, 3.43, 3.450, -5.20, 4.95, "Mat_Parquet_Oak", bevel=0.003, uv_scale=0.50, parent=grp)
    # Front exposed concrete fascia strip of 2nd floor slab across right half
    add_box_3("Slab_F2_FrontFascia", 1.20, 6.85, 3.20, 3.450, 4.95, 5.02, "Mat_Plaster_Warm", bevel=0.012, parent=grp)

    # --- F. CANTILEVERED MODERNIST ROOF (Y in [6.35, 6.70], 0.60 m overhang!) ---
    add_box_3("Roof_Main_Slab", -7.60, 7.60, 6.35, 6.70, -6.00, 5.60, "Mat_Plaster_Warm", bevel=0.022, uv_scale=0.30, parent=grp)
    # Dark anodized drip-edge coping around full roof perimeter
    add_box_3("Roof_Coping_South", -7.62, 7.62, 6.66, 6.82, 5.42, 5.62, "Mat_Alum_Bronze", bevel=0.012, parent=grp)
    add_box_3("Roof_Coping_North", -7.62, 7.62, 6.66, 6.82, -6.02, -5.82, "Mat_Alum_Bronze", bevel=0.012, parent=grp)
    add_box_3("Roof_Coping_West", -7.62, -7.42, 6.66, 6.82, -5.82, 5.42, "Mat_Alum_Bronze", bevel=0.012, parent=grp)
    add_box_3("Roof_Coping_East", 7.42, 7.62, 6.66, 6.82, -5.82, 5.42, "Mat_Alum_Bronze", bevel=0.012, parent=grp)
    # Gravel roof bed inside parapet
    add_box_3("Roof_Gravel_Bed", -7.42, 7.42, 6.70, 6.74, -5.82, 5.42, "Mat_Roof_Gravel", bevel=0.005, parent=grp)
    # Warm soffit LED perimeter cove lights recessed under roof overhang (Y = 6.335..6.35)
    add_box_3("Roof_Soffit_LED_South", -7.25, 7.25, 6.335, 6.35, 5.24, 5.31, "Mat_LED_Warm", bevel=0.002, parent=grp)
    add_box_3("Roof_Soffit_LED_West", -7.31, -7.24, 6.335, 6.35, -5.20, 5.24, "Mat_LED_Warm", bevel=0.002, parent=grp)
    # Interior warm ceiling cove light strips in double-height living room
    add_box_3("Living_Ceiling_LED_North", -6.50, 1.00, 6.335, 6.35, -2.35, -2.28, "Mat_LED_Warm", bevel=0.002, parent=grp)
    add_box_3("Living_Ceiling_LED_South", -6.50, 1.00, 6.335, 6.35, 4.45, 4.52, "Mat_LED_Warm", bevel=0.002, parent=grp)


# ---------------------------------------------------------------------------
# SECTION 3: Flawless 13-Tread Staircase (Dual Sloped Stringers + Parallel Glass Railing)
# ---------------------------------------------------------------------------
def build_staircase(root_grp):
    grp = make_empty_3("Staircase", 0, 0, 0, parent=root_grp)

    n_steps = 13
    y_floor2 = 3.450
    tread_thick = 0.055
    x0_tread, x1_tread = 1.35, 2.45
    z_start = 2.25
    z_end = -2.25
    dz = (z_start - z_end) / (n_steps - 1)  # 4.50 / 12 = 0.375 m
    rise = y_floor2 / n_steps                # 0.265385 m
    slope = (y_floor2 - rise) / (z_start - z_end)  # dY / d(-Z) = 0.707692

    # 13 Beveled Solid Oak Treads (i=0: Y_top=0.2654, Z=+2.25 ... i=12: Y_top=3.450, Z=-2.25 flush to landing Z=-2.55!)
    tread_objs = []
    for i in range(n_steps):
        y_top = (i + 1) * rise
        y_bot = y_top - tread_thick
        zc = z_start - i * dz
        if i == n_steps - 1:
            # Top tread meets upper landing slab flush at Z = -2.55 with 0 mm gap!
            zt0 = -2.55
            zt1 = zc + 0.19
        else:
            zt0 = zc - 0.19
            zt1 = zc + 0.19
        t_obj = add_box_3(
            f"Stair_Tread_{i:02d}",
            x0_tread, x1_tread,
            y_bot, y_top,
            zt0, zt1,
            "Mat_Oak_Warm",
            bevel=0.008,
            bevel_segs=2,
            uv_scale=0.8,
            parent=grp,
        )
        tread_objs.append(t_obj)

        # Steel saddle support brackets physically connecting tread underside to both stringers!
        for sx_c, tag in ((1.52, "L"), (2.28, "R")):
            add_box_3(
                f"Stair_Saddle_{i:02d}_{tag}",
                sx_c - 0.055, sx_c + 0.055,
                y_bot - 0.035, y_bot,
                zc - 0.08, zc + 0.08,
                "Mat_Steel_Charcoal",
                bevel=0.003,
                parent=grp,
            )

    # TWO Sloped Steel Box Stringers built directly from analytical 3D vertices along the stair slope!
    # Line of tread bottoms: y_line(z) = (rise - tread_thick) + slope * (z_start - z)
    # At z = +2.25: y = 0.2104; at z = -2.25: y = 3.3950
    def y_tread_bot(z):
        return (rise - tread_thick) + slope * (z_start - z)

    # Where does top edge of stringer hit floor Y = 0.000?
    # 0.2104 + 0.707692 * (2.25 - z) = 0  => z_floor_top = 2.25 + 0.2104/0.707692 = 2.5473
    # Vertical thickness of stringer beam: dh = 0.22 / cos(alpha) ≈ 0.270 m
    dh_vert = 0.24
    z_bot_front = 2.50   # front nose anchored into floor at Y = 0.000
    z_bot_back = 2.16    # bottom back heel on floor at Y = 0.000
    z_top_slab = -2.55   # bolts directly into 2nd-floor slab fascia at Z = -2.55!

    for sx_c, s_name in ((1.52, "Stair_Stringer_L"), (2.28, "Stair_Stringer_R")):
        hw = 0.042  # 8.4 cm wide box steel stringer
        # 2D side profile in (Y, Z) clockwise:
        # P0: Floor heel front (Y=0.000, Z=2.52)
        # P1: Just under step 0 front (Y=0.14, Z=2.36) -> actually follow exact slope line cleanly!
        # Let's define exact 6-point profile in (Y, Z):
        # 0: floor front toe (Y=0.000, Z=2.52)
        # 1: top of stringer at z=2.35 (Y=y_tread_bot(2.35)=0.140, Z=2.35)
        # 2: top of stringer at z=-2.25 (Y=3.395, Z=-2.25)
        # 3: horizontal top lug into slab (Y=3.395, Z=-2.55)
        # 4: slab bottom face (Y=3.155, Z=-2.55)
        # 5: sloped soffit meeting floor at Y=0.000: y_tread_bot(z) - dh_vert = 0 => z = 2.25 - (dh_vert - 0.2104)/slope = 2.208
        z_soffit_floor = z_start - (dh_vert - (rise - tread_thick)) / slope
        profile_yz = [
            (0.000, z_start + (rise - tread_thick) / slope),  # exact point where top line hits Y=0 (Z=2.547)
            (y_tread_bot(-2.25), -2.25),                      # top at last tread (Y=3.395, Z=-2.25)
            (y_tread_bot(-2.25), z_top_slab),                 # horizontal top bolted into slab (Y=3.395, Z=-2.55)
            (y_tread_bot(-2.25) - dh_vert, z_top_slab),       # bottom at slab face (Y=3.155, Z=-2.55)
            (y_tread_bot(-2.25) - dh_vert, -2.25),            # corner under top tread
            (0.000, z_soffit_floor),                          # bottom soffit hits floor at Y=0.000 (Z=2.208)
        ]
        # Extrude profile across X in [sx_c - hw, sx_c + hw]
        verts = []
        for x_side in (sx_c - hw, sx_c + hw):
            for (py, pz) in profile_yz:
                verts.append((x_side, py, pz))
        n = len(profile_yz)
        faces = [
            list(range(n)),                         # left side
            list(reversed(range(n, 2 * n))),        # right side
        ]
        for k in range(n):
            kn = (k + 1) % n
            faces.append([k, kn, n + kn, n + k])
        add_prism_3(s_name, verts, faces, "Mat_Steel_Charcoal", bevel=0.005, uv_scale=1.0, parent=grp)

        # Floor anchor steel plate at Y = 0.000..0.015
        add_box_3(
            f"{s_name}_Anchor",
            sx_c - 0.08, sx_c + 0.08,
            0.000, 0.016,
            z_soffit_floor - 0.06, 2.58,
            "Mat_Steel_Charcoal", bevel=0.003, parent=grp,
        )

    # PARALLEL SLOPED GLASS BALUSTRADE + OAK HANDRAIL + VERTICAL POSTS (West edge X = 1.30)
    # Built directly from exact 3D endpoints so slope matches stair treads 100% identically!
    def y_tread_top_line(z):
        return rise + slope * (z_start - z)

    z_rail_bot = 2.32
    z_rail_top = -2.25
    y_rail_bot_base = max(0.05, y_tread_top_line(z_rail_bot) - 0.06)
    y_rail_top_base = y_tread_top_line(z_rail_top) - 0.06  # 3.390
    rail_h = 1.02  # 1.02 m balustrade height above tread line -> meets mezzanine handrail at Y = 4.41!

    # Glass panel along slope (X in [1.288, 1.312])
    gx0, gx1 = 1.290, 1.310
    glass_prof_yz = [
        (y_rail_bot_base, z_rail_bot),
        (y_rail_top_base, z_rail_top),
        (y_rail_top_base, -2.60),              # joins horizontal mezzanine corner cleanly!
        (y_floor2 + 0.98, -2.60),              # top at landing Y = 4.43
        (y_floor2 + 0.98, z_rail_top),         # top knee at top tread Y = 4.43
        (y_rail_bot_base + rail_h, z_rail_bot),# bottom-front top corner Y = 1.18
    ]
    g_verts = []
    for xs in (gx0, gx1):
        for py, pz in glass_prof_yz:
            g_verts.append((xs, py, pz))
    gn = len(glass_prof_yz)
    g_faces = [list(range(gn)), list(reversed(range(gn, 2 * gn)))]
    for k in range(gn):
        kn = (k + 1) % gn
        g_faces.append([k, kn, gn + kn, gn + k])
    add_prism_3("Stair_Railing_Glass", g_verts, g_faces, "Mat_Glass_Clear", bevel=0.002, parent=grp)

    # Sloped Oak Handrail capped directly on top of glass panel (X in [1.27, 1.33])
    hx0, hx1 = 1.270, 1.330
    hr_thick = 0.052
    hr_prof_yz = [
        (y_rail_bot_base + rail_h, z_rail_bot + 0.03),
        (y_floor2 + 0.98, z_rail_top),
        (y_floor2 + 0.98, -2.62),
        (y_floor2 + 0.98 + hr_thick, -2.62),
        (y_floor2 + 0.98 + hr_thick, z_rail_top + 0.015),
        (y_rail_bot_base + rail_h + hr_thick, z_rail_bot + 0.03),
    ]
    h_verts = []
    for xs in (hx0, hx1):
        for py, pz in hr_prof_yz:
            h_verts.append((xs, py, pz))
    hn = len(hr_prof_yz)
    h_faces = [list(range(hn)), list(reversed(range(hn, 2 * hn)))]
    for k in range(hn):
        kn = (k + 1) % hn
        h_faces.append([k, kn, hn + kn, hn + k])
    add_prism_3("Stair_Handrail", h_verts, h_faces, "Mat_Oak_Warm", bevel=0.008, parent=grp)

    # 5 Vertical Dark-Bronze Balustrade Stanchion Posts anchored cleanly to treads/stringer
    for idx, pz in enumerate((2.25, 1.125, 0.0, -1.125, -2.25)):
        py_base = y_tread_top_line(pz) - tread_thick
        py_top = min(y_floor2 + 0.98, (y_rail_bot_base + rail_h) + slope * (z_rail_bot - pz))
        add_box_3(
            f"Stair_Post_{idx}",
            1.282, 1.318,
            py_base, py_top,
            pz - 0.018, pz + 0.018,
            "Mat_Alum_Bronze", bevel=0.003, parent=grp,
        )
        # Side standoff bolt bracket tying post cleanly into oak tread edge
        add_box_3(
            f"Stair_PostBracket_{idx}",
            1.30, 1.36,
            py_base + 0.01, py_base + 0.045,
            pz - 0.02, pz + 0.02,
            "Mat_Alum_Bronze", bevel=0.002, parent=grp,
        )

    # Horizontal Mezzanine Glass Balustrade (Z = -2.60, X in [-6.80, +1.30])
    add_box_3("Mezzanine_Railing_Glass", -6.80, 1.30, y_floor2, y_floor2 + 0.98, -2.61, -2.59, "Mat_Glass_Clear", bevel=0.0, parent=grp)
    add_box_3("Mezzanine_Railing_Handrail", -6.80, 1.33, y_floor2 + 0.98, y_floor2 + 0.98 + hr_thick, -2.63, -2.57, "Mat_Oak_Warm", bevel=0.008, parent=grp)
    for mx in (-6.76, -4.80, -2.80, -0.80, 1.30):
        add_box_3(f"Mezzanine_Post_{mx:.2f}", mx - 0.018, mx + 0.018, y_floor2, y_floor2 + 0.98, -2.62, -2.58, "Mat_Alum_Bronze", bevel=0.003, parent=grp)

    # South Stairwell Apron Safety Balustrade (Z = +2.58, X in [+1.24, +2.60] and West edge X = +1.24, Z in [+2.58, +4.90])
    add_box_3("Apron_Railing_NorthGlass", 1.24, 2.60, y_floor2, y_floor2 + 0.98, 2.57, 2.59, "Mat_Glass_Clear", bevel=0.0, parent=grp)
    add_box_3("Apron_Railing_NorthRail", 1.22, 2.60, y_floor2 + 0.98, y_floor2 + 0.98 + hr_thick, 2.55, 2.61, "Mat_Oak_Warm", bevel=0.008, parent=grp)
    add_box_3("Apron_Railing_WestGlass", 1.23, 1.25, y_floor2, y_floor2 + 0.98, 2.58, 4.90, "Mat_Glass_Clear", bevel=0.0, parent=grp)
    add_box_3("Apron_Railing_WestRail", 1.21, 1.27, y_floor2 + 0.98, y_floor2 + 0.98 + hr_thick, 2.55, 4.92, "Mat_Oak_Warm", bevel=0.008, parent=grp)

    return tread_objs


# ---------------------------------------------------------------------------
# SECTION 4: 1st Floor Living Room (Marble Bio-Fireplace, 85" OLED TV, Poly Haven Furniture)
# ---------------------------------------------------------------------------
def build_living_room(root_grp):
    grp = make_empty_3("LivingRoom", 0, 0, 0, parent=root_grp)

    # --- A. MARBLE FIREPLACE & TV MONOLITH (Strictly Y in [0.00, 3.195] -> NEVER pierces mezzanine slab!) ---
    # Toe-kick shadow base
    add_box_3("Living_Hearth_ToeKick", -5.15, -1.25, 0.000, 0.07, -5.20, -4.84, "Mat_Steel_Charcoal", bevel=0.004, parent=grp)
    # Marble hearth bench (Y in [0.07, 0.36], Z in [-5.20, -4.76])
    add_box_3("Living_Hearth_Bench", -5.20, -1.20, 0.07, 0.36, -5.20, -4.76, "Mat_Marble_Arch", bevel=0.012, uv_scale=0.5, parent=grp)

    # Recessed Bio-Fireplace Portal Surround (Z in [-5.20, -4.85], cavity X in [-4.22, -2.18], Y in [0.36, 0.92])
    add_box_3("Living_Fireplace_CheekL", -5.20, -4.22, 0.36, 0.92, -5.20, -4.85, "Mat_Marble_Arch", bevel=0.010, uv_scale=0.5, parent=grp)
    add_box_3("Living_Fireplace_CheekR", -2.18, -1.20, 0.36, 0.92, -5.20, -4.85, "Mat_Marble_Arch", bevel=0.010, uv_scale=0.5, parent=grp)
    add_box_3("Living_Fireplace_Wall", -5.20, -1.20, 0.92, 3.195, -5.20, -4.85, "Mat_Marble_Arch", bevel=0.012, uv_scale=0.45, parent=grp)

    # Firebox dark refractory lining INSIDE the recessed cavity (Z = -5.19..-4.87)
    add_box_3("Living_Firebox_Back", -4.22, -2.18, 0.36, 0.92, -5.20, -5.16, "Mat_Firebox_Refractory", bevel=0.002, parent=grp)
    add_box_3("Living_Firebox_Top", -4.22, -2.18, 0.89, 0.92, -5.16, -4.86, "Mat_Firebox_Refractory", bevel=0.002, parent=grp)
    add_box_3("Living_Firebox_SideL", -4.22, -4.18, 0.36, 0.92, -5.16, -4.86, "Mat_Firebox_Refractory", bevel=0.002, parent=grp)
    add_box_3("Living_Firebox_SideR", -2.22, -2.18, 0.36, 0.92, -5.16, -4.86, "Mat_Firebox_Refractory", bevel=0.002, parent=grp)
    # Brushed Stainless Bio-Burner Tray strictly INSIDE the firebox at Z = -5.04 (so Three.js fire at Z=-5.05 burns INSIDE!)
    add_box_3("Living_Fireplace_Burner", -3.90, -2.50, 0.36, 0.42, -5.11, -4.97, "Mat_Chrome_Steel", bevel=0.005, parent=grp)
    add_box_3("Living_Fireplace_BurnerSlot", -3.76, -2.64, 0.415, 0.426, -5.06, -5.02, "Mat_Firebox_Refractory", bevel=0.001, parent=grp)
    # Low tempered glass wind-guard across front of firebox
    add_box_3("Living_Fireplace_GlassGuard", -4.05, -2.35, 0.36, 0.50, -4.90, -4.89, "Mat_Glass_Clear", bevel=0.0, parent=grp)

    # Flanking Vertical Oak Acoustic Slats (strictly Y in [0.00, 3.185] — NEVER piercing mezzanine!)
    for sx in [round(-6.60 + i * 0.10, 3) for i in range(13)]:
        add_box_3(f"Living_Slat_L_{sx:.2f}", sx - 0.022, sx + 0.022, 0.000, 3.185, -5.20, -5.14, "Mat_Oak_Warm", bevel=0.004, parent=grp)
    for sx in [round(-1.05 + i * 0.10, 3) for i in range(19)]:
        add_box_3(f"Living_Slat_R_{sx:.2f}", sx - 0.022, sx + 0.022, 0.000, 3.185, -5.20, -5.14, "Mat_Oak_Warm", bevel=0.004, parent=grp)

    # --- B. 85" ULTRA-THIN WALL-MOUNTED OLED TV (Clean Z offsets, ZERO Z-fighting!) ---
    # Wall bracket (Z in [-4.85, -4.815])
    add_box_3("Living_TV_Mount", -3.85, -2.55, 1.52, 2.12, -4.85, -4.815, "Mat_Steel_Charcoal", bevel=0.004, parent=grp)
    # Ultra-slim dark aluminum OLED frame (1.90 m x 1.07 m, Z in [-4.815, -4.785])
    add_box_3("Living_TV_Frame", -4.15, -2.25, 1.28, 2.35, -4.815, -4.785, "Mat_Alum_Bronze", bevel=0.005, parent=grp)
    # Named OLED screen mesh with clean [0..1] planar UV map proud at Z = -4.783!
    tv_mesh = bpy.data.meshes.new("Living_TV_Screen_Mesh")
    bm = bmesh.new()
    x_l, x_r = -4.135, -2.265
    y_b, y_t = 1.295, 2.335
    z_scr = -4.783
    v0 = bm.verts.new(t2b(x_l, y_b, z_scr))
    v1 = bm.verts.new(t2b(x_r, y_b, z_scr))
    v2 = bm.verts.new(t2b(x_r, y_t, z_scr))
    v3 = bm.verts.new(t2b(x_l, y_t, z_scr))
    face = bm.faces.new([v0, v1, v2, v3])
    uv_layer = bm.loops.layers.uv.verify()
    uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    for loop, uv in zip(face.loops, uvs):
        loop[uv_layer].uv = uv
    bm.to_mesh(tv_mesh)
    bm.free()
    tv_screen = bpy.data.objects.new("Living_TV_Screen", tv_mesh)
    tv_screen.data.materials.append(MATERIALS["Mat_OLED_Screen"])
    register_obj(tv_screen, parent=grp)

    # --- C. ROUNDED DESIGNER AREA RUG (Soft beveled edges, Y in [0.000, 0.012]) ---
    add_rounded_rect_3("Living_Rug", -3.15, -0.75, 0.000, 0.012, 4.30, 4.40, 0.35, "Mat_Textile_Cream", uv_scale=1.2, parent=grp)

    # --- D. REAL POLY HAVEN CC0 FURNITURE (All verified min_y = 0.000!) ---
    # 1) Modern Sofa (sofa_02): facing -Z toward fireplace/TV (rot_y_deg = 180)
    sofa = place_ph_model(
        "sofa_02", "Living_Sofa",
        x3=-3.20, y3_ground=0.000, z3=0.65,
        rot_y_deg=180.0, scale=1.28, max_tex_res=1024, parent=grp,
    )
    # 2) Round Marble & Metal Coffee Table (coffee_table_round_01)
    coffee_table = place_ph_model(
        "coffee_table_round_01", "Living_CoffeeTable",
        x3=-3.20, y3_ground=0.000, z3=-1.28,
        rot_y_deg=18.0, scale=0.92, max_tex_res=1024, parent=grp,
    )
    _, ct_top_y = get_exact_mesh_y_bounds_3(coffee_table)
    # 3) Ceramic Vase (ceramic_vase_01) strictly resting ON TOP of coffee table!
    vase = place_ph_model(
        "ceramic_vase_01", "Living_Vase",
        x3=-3.00, y3_ground=ct_top_y, z3=-1.36,
        rot_y_deg=25.0, scale=0.88, max_tex_res=512, parent=grp,
    )
    # 4) Designer Modern Armchair (modern_arm_chair_01) angled ~35 deg toward coffee table & fireplace
    # At rot_y_deg=215 (or -145), chair faces (-0.57, -0.82) in (X, Z) -> inward toward table & TV!
    armchair = place_ph_model(
        "modern_arm_chair_01", "Living_Armchair",
        x3=-1.05, y3_ground=0.000, z3=-0.75,
        rot_y_deg=216.0, scale=1.00, max_tex_res=1024, parent=grp,
    )
    # 5) Lush Leafy Potted Plant (potted_plant_02, decimated cleanly & instanced) in bright window corner
    plant_lr = place_ph_model(
        "potted_plant_02", "Living_Plant",
        x3=-5.95, y3_ground=0.000, z3=2.65,
        rot_y_deg=35.0, scale=1.35, decimate_ratio=0.22, max_tex_res=768, parent=grp,
    )

    # --- E. DOUBLE-HEIGHT ARCHITECTURAL CHANDELIER / PENDANT OVER LIVING AREA ---
    # Sleek bronze stem + Poly Haven modern_ceiling_lamp_01 hanging cleanly from Y = 6.35 down to Y ≈ 3.85
    add_cyl_3("Living_Pendant_Canopy", -3.20, -1.28, 6.31, 6.35, 0.14, 0.14, 24, "Mat_Alum_Bronze", bevel=0.004, parent=grp)
    add_cyl_3("Living_Pendant_Downrod", -3.20, -1.28, 4.78, 6.32, 0.009, 0.009, 12, "Mat_Alum_Bronze", parent=grp)
    place_ph_model(
        "modern_ceiling_lamp_01", "Living_CeilingLamp_Main",
        x3=-3.20, y3_ground=4.82, z3=-1.28,
        rot_y_deg=0.0, scale=1.18, max_tex_res=512, hang_from_top=True, parent=grp,
    )

    # --- F. CURTAIN TRACK & NAMED MARKERS FOR THREE.JS LIVE CURTAINS (Strictly clear of Mezzanine Z >= -2.40!) ---
    add_box_3("Curtain_Track_Rail_West", -6.62, -6.54, 6.29, 6.35, -2.40, 4.65, "Mat_Alum_Bronze", bevel=0.003, parent=grp)
    make_empty_3("Curtain_Track_West", -6.58, 6.29, 1.12, parent=grp)
    make_empty_3("Curtain_Floor_Anchor", -6.58, 0.005, 1.12, parent=grp)

    return {
        "sofa": sofa,
        "coffee_table": coffee_table,
        "vase": vase,
        "armchair": armchair,
        "plant_lr": plant_lr,
        "ct_top_y": ct_top_y,
    }


# ---------------------------------------------------------------------------
# SECTION 5: 1st Floor Kitchen (Marble Island, Recessed Sink, Curved Faucet, 3 Stools)
# ---------------------------------------------------------------------------
def build_kitchen(root_grp):
    grp = make_empty_3("Kitchen", 0, 0, 0, parent=root_grp)

    # --- A. BACK CABINETRY RUN (Z in [-5.20, -4.55], strictly Y <= 3.160 -> 4 cm below slab Y=3.200!) ---
    # Left tall pantry cabinet (X in [2.85, 3.72])
    add_box_3("Kitchen_TallCabinet_L", 2.85, 3.72, 0.000, 3.160, -5.20, -4.56, "Mat_Cabinet_Matte", bevel=0.008, parent=grp)
    # Right tall pantry & built-in fridge/oven tower (X in [5.78, 6.68])
    add_box_3("Kitchen_TallCabinet_R", 5.78, 6.68, 0.000, 3.160, -5.20, -4.56, "Mat_Cabinet_Matte", bevel=0.008, parent=grp)
    # Built-in glass oven door accent on right tower
    add_box_3("Kitchen_Oven_Glass", 5.90, 6.56, 0.96, 1.56, -4.56, -4.54, "Mat_OLED_Screen", bevel=0.004, parent=grp)
    add_box_3("Kitchen_Oven_Handle", 5.96, 6.50, 1.48, 1.51, -4.54, -4.50, "Mat_Brass_Brushed", bevel=0.003, parent=grp)

    # Center counter bay (X in [3.72, 5.78]) — zero overlap with tall towers!
    add_box_3("Kitchen_BaseCabinets", 3.72, 5.78, 0.000, 0.86, -5.20, -4.58, "Mat_Cabinet_Matte", bevel=0.006, parent=grp)
    add_box_3("Kitchen_BackCounter", 3.72, 5.78, 0.86, 0.90, -5.20, -4.54, "Mat_Marble_Arch", bevel=0.008, uv_scale=0.6, parent=grp)
    # Induction cooktop flush on counter
    add_box_3("Kitchen_Cooktop", 4.35, 5.15, 0.90, 0.91, -5.06, -4.64, "Mat_OLED_Screen", bevel=0.002, parent=grp)
    # Marble backsplash FLUSH against North wall Z = -5.20 (0 mm gap!)
    add_box_3("Kitchen_Backsplash", 3.72, 5.78, 0.90, 1.56, -5.20, -5.175, "Mat_Marble_Arch", bevel=0.004, uv_scale=0.6, parent=grp)
    # Upper wall cabinets (Y in [1.56, 3.160], flush to North wall)
    add_box_3("Kitchen_UpperCabinets", 3.72, 5.78, 1.56, 3.160, -5.20, -4.78, "Mat_Walnut_Dark", bevel=0.008, parent=grp)
    # Warm under-cabinet LED strip
    add_box_3("Kitchen_UnderCab_LED", 3.78, 5.72, 1.548, 1.56, -5.14, -5.08, "Mat_LED_Warm", bevel=0.002, parent=grp)

    # --- B. SCULPTED MARBLE ISLAND WITH TRUE RECESSED STAINLESS SINK & CURVED FAUCET ---
    # Island bounds: X in [3.45, 6.05], Z in [-2.95, -2.02], Y in [0.000, 0.92]
    # Recessed dark toe-kick plinth
    add_box_3("Kitchen_Island_Plinth", 3.55, 5.95, 0.000, 0.08, -2.88, -2.14, "Mat_Steel_Charcoal", bevel=0.005, parent=grp)
    # Lower island cabinet body (stops at Y=0.72 around sink zone, full height outside)
    add_box_3("Kitchen_Island_BodyL", 3.48, 4.22, 0.08, 0.87, -2.93, -2.12, "Mat_Cabinet_Matte", bevel=0.008, parent=grp)
    add_box_3("Kitchen_Island_BodyR", 4.98, 6.02, 0.08, 0.87, -2.93, -2.12, "Mat_Cabinet_Matte", bevel=0.008, parent=grp)
    add_box_3("Kitchen_Island_BodyUnderSink", 4.22, 4.98, 0.08, 0.69, -2.93, -2.12, "Mat_Cabinet_Matte", bevel=0.006, parent=grp)
    # Waterfall marble side cheeks
    add_box_3("Kitchen_Island_WaterfallL", 3.45, 3.50, 0.000, 0.92, -2.95, -2.02, "Mat_Marble_Arch", bevel=0.008, uv_scale=0.6, parent=grp)
    add_box_3("Kitchen_Island_WaterfallR", 6.00, 6.05, 0.000, 0.92, -2.95, -2.02, "Mat_Marble_Arch", bevel=0.008, uv_scale=0.6, parent=grp)
    # Countertop framed around true sink opening (Sink opening: X in [4.24, 4.96], Z in [-2.76, -2.30])
    add_box_3("Kitchen_Island_TopL", 3.50, 4.24, 0.87, 0.92, -2.95, -1.94, "Mat_Marble_Arch", bevel=0.007, uv_scale=0.6, parent=grp)
    add_box_3("Kitchen_Island_TopR", 4.96, 6.00, 0.87, 0.92, -2.95, -1.94, "Mat_Marble_Arch", bevel=0.007, uv_scale=0.6, parent=grp)
    add_box_3("Kitchen_Island_TopN", 4.24, 4.96, 0.87, 0.92, -2.95, -2.76, "Mat_Marble_Arch", bevel=0.007, uv_scale=0.6, parent=grp)
    add_box_3("Kitchen_Island_TopS", 4.24, 4.96, 0.87, 0.92, -2.30, -1.94, "Mat_Marble_Arch", bevel=0.007, uv_scale=0.6, parent=grp)

    # Recessed Stainless Steel Sink Basin (hollow inside, Y in [0.69, 0.91])
    add_box_3("Kitchen_Sink_Floor", 4.24, 4.96, 0.69, 0.71, -2.76, -2.30, "Mat_Chrome_Steel", bevel=0.003, parent=grp)
    add_box_3("Kitchen_Sink_WallL", 4.24, 4.26, 0.71, 0.91, -2.76, -2.30, "Mat_Chrome_Steel", bevel=0.002, parent=grp)
    add_box_3("Kitchen_Sink_WallR", 4.94, 4.96, 0.71, 0.91, -2.76, -2.30, "Mat_Chrome_Steel", bevel=0.002, parent=grp)
    add_box_3("Kitchen_Sink_WallN", 4.26, 4.94, 0.71, 0.91, -2.76, -2.74, "Mat_Chrome_Steel", bevel=0.002, parent=grp)
    add_box_3("Kitchen_Sink_WallS", 4.26, 4.94, 0.71, 0.91, -2.32, -2.30, "Mat_Chrome_Steel", bevel=0.002, parent=grp)
    add_cyl_3("Kitchen_Sink_Drain", 4.60, -2.53, 0.708, 0.715, 0.042, 0.042, 20, "Mat_Steel_Charcoal", parent=grp)

    # Curved Architectural Gooseneck Faucet mounted cleanly on marble rim behind sink (X=4.60, Z=-2.84)
    add_cyl_3("Kitchen_Faucet_Base", 4.60, -2.84, 0.92, 0.96, 0.026, 0.022, 16, "Mat_Brass_Brushed", bevel=0.003, parent=grp)
    faucet_pts = [
        (4.60, 0.95, -2.84),
        (4.60, 1.15, -2.84),
        (4.60, 1.24, -2.82),
        (4.60, 1.28, -2.75),
        (4.60, 1.27, -2.67),
        (4.60, 1.22, -2.62),
        (4.60, 1.15, -2.60),
    ]
    add_tube_3("Kitchen_Faucet", faucet_pts, radius=0.011, segs=12, mat_name="Mat_Brass_Brushed", parent=grp)
    # Side mixer lever
    add_tube_3("Kitchen_Faucet_Lever", [(4.62, 0.98, -2.84), (4.69, 1.00, -2.84)], radius=0.007, segs=10, mat_name="Mat_Brass_Brushed", parent=grp)

    # --- C. 3 SCULPTED CURVED BAR STOOLS (Strictly grounded at min_y = 0.000!) ---
    stool_objs = []
    for idx, sx in enumerate((3.95, 4.75, 5.55), start=1):
        sz = -1.68
        s_root = make_empty_3(f"Kitchen_Stool_{idx}", sx, 0.000, sz, parent=grp)
        # 4 sleek tapered angled legs going from Y=0.000 up to seat underside Y=0.64
        for lx_s, lz_s in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            p_bot = (sx + lx_s * 0.19, 0.000, sz + lz_s * 0.19)
            p_top = (sx + lx_s * 0.13, 0.64, sz + lz_s * 0.13)
            add_tube_3(f"Kitchen_Stool_{idx}_Leg_{lx_s}_{lz_s}", [p_bot, p_top], 0.012, 10, "Mat_Alum_Bronze", parent=s_root)
        # Circular footrest ring at Y=0.23
        ring_pts = []
        for k in range(21):
            a = 2.0 * math.pi * (k / 20.0)
            ring_pts.append((sx + 0.165 * math.cos(a), 0.23, sz + 0.165 * math.sin(a)))
        add_tube_3(f"Kitchen_Stool_{idx}_Footrest", ring_pts, 0.008, 8, "Mat_Brass_Brushed", parent=s_root)
        # Plush rounded upholstered seat cushion (Y in [0.64, 0.70])
        add_cyl_3(f"Kitchen_Stool_{idx}_SeatBase", sx, sz, 0.635, 0.66, 0.195, 0.205, 24, "Mat_Walnut_Dark", bevel=0.006, parent=s_root)
        add_cyl_3(f"Kitchen_Stool_{idx}_SeatPad", sx, sz, 0.66, 0.705, 0.195, 0.190, 24, "Mat_Leather_Cognac", bevel=0.018, parent=s_root)
        # Curved wrap-around walnut backrest (facing -Z toward island, so backrest sits on +Z side!)
        back_pts = []
        for k in range(13):
            # Arc on +Z side (angle from 25 deg to 155 deg)
            a = math.radians(22.0 + 136.0 * (k / 12.0))
            back_pts.append((sx + 0.185 * math.cos(a), 0.84, sz + 0.185 * math.sin(a)))
        add_tube_3(f"Kitchen_Stool_{idx}_Backrest", back_pts, 0.032, 12, "Mat_Walnut_Dark", parent=s_root)
        # Backrest vertical supports tying into seat
        for a_deg in (45.0, 135.0):
            a = math.radians(a_deg)
            bx = sx + 0.175 * math.cos(a)
            bz = sz + 0.175 * math.sin(a)
            add_tube_3(f"Kitchen_Stool_{idx}_BackPost_{int(a_deg)}", [(bx, 0.64, bz), (bx, 0.84, bz)], 0.011, 8, "Mat_Alum_Bronze", parent=s_root)
        # Fix world-space transform of child meshes (since children were created at world coords, adjust relative to s_root)
        for ch in list(s_root.children):
            ch.location -= s_root.location
        stool_objs.append(s_root)

    # --- D. TWO POLY HAVEN PENDANT LAMPS OVER ISLAND (Hanging strictly from slab soffit Y = 3.200!) ---
    for idx, px in enumerate((4.20, 5.30), start=1):
        place_ph_model(
            "modern_ceiling_lamp_01", f"Kitchen_Pendant_{idx}",
            x3=px, y3_ground=3.200, z3=-2.48,
            rot_y_deg=0.0, scale=0.88, max_tex_res=512, hang_from_top=True, parent=grp,
        )

    return stool_objs


# ---------------------------------------------------------------------------
# SECTION 6: Warm Architectural Plaster MiMiPanel Feature Wall & Real Bathroom (WLS4)
# ---------------------------------------------------------------------------
def build_mimipanel_wall_and_bathroom(root_grp):
    # --- A. MiMiPanel WALL (X in [+2.80, +5.40], front face strictly at Z = +0.15!) ---
    mp_grp = make_empty_3("MiMiPanel_Zone", 0, 0, 0, parent=root_grp)
    # Bright warm-light architectural plaster wall (thickness Z in [-0.03, +0.15], Y in [0.000, 3.200])
    add_box_3("MiMiPanel_Wall", 2.80, 5.40, 0.000, 3.200, -0.03, 0.15, "Mat_Plaster_MiMiPanel", bevel=0.012, uv_scale=0.45, parent=mp_grp)
    # Subtle minimalist brushed-brass architectural shadow frame around the panel zone (leaves center flat at Z=+0.15)
    add_box_3("MiMiPanel_Trim_Top", 3.40, 4.70, 2.34, 2.365, 0.145, 0.165, "Mat_Brass_Brushed", bevel=0.003, parent=mp_grp)
    add_box_3("MiMiPanel_Trim_Bot", 3.40, 4.70, 1.255, 1.28, 0.145, 0.165, "Mat_Brass_Brushed", bevel=0.003, parent=mp_grp)
    add_box_3("MiMiPanel_Trim_L", 3.40, 3.425, 1.28, 2.34, 0.145, 0.165, "Mat_Brass_Brushed", bevel=0.003, parent=mp_grp)
    add_box_3("MiMiPanel_Trim_R", 4.675, 4.70, 1.28, 2.34, 0.145, 0.165, "Mat_Brass_Brushed", bevel=0.003, parent=mp_grp)
    # Subtle warm grazing LED accent slot near ceiling above MiMiPanel wall
    add_box_3("MiMiPanel_TopLED", 3.00, 5.20, 3.185, 3.200, 0.18, 0.23, "Mat_LED_Warm", bevel=0.002, parent=mp_grp)
    # Named mount point for MiMiPanel Three.js interactive panel
    make_empty_3("MiMiPanel_Mount", 4.05, 1.80, 0.155, parent=mp_grp)

    # --- B. REAL BATHROOM / WET ZONE (X in [+2.80, +6.80], Z in [+1.40, +4.85], Y = 0.000) ---
    b_grp = make_empty_3("Bathroom", 0, 0, 0, parent=root_grp)

    # Sleek partial architectural frosted-glass partition along stair hall edge (X = 2.82, Z in [1.60, 4.40])
    add_box_3("Bathroom_GlassPartition_FrameB", 2.80, 2.85, 0.000, 0.035, 1.60, 4.40, "Mat_Alum_Bronze", bevel=0.003, parent=b_grp)
    add_box_3("Bathroom_GlassPartition_FrameT", 2.80, 2.85, 3.15, 3.20, 1.60, 4.40, "Mat_Alum_Bronze", bevel=0.003, parent=b_grp)
    add_box_3("Bathroom_GlassPartition_FrameN", 2.80, 2.85, 0.035, 3.15, 1.60, 1.64, "Mat_Alum_Bronze", bevel=0.003, parent=b_grp)
    add_box_3("Bathroom_GlassPartition_FrameS", 2.80, 2.85, 0.035, 3.15, 4.36, 4.40, "Mat_Alum_Bronze", bevel=0.003, parent=b_grp)
    add_box_3("Bathroom_GlassPartition_Glass", 2.82, 2.835, 0.035, 3.15, 1.64, 4.36, "Mat_Glass_Frosted", bevel=0.0, parent=b_grp)

    # 1) Sculptural Freestanding Oval Bathtub (Subsurf organic stone resin shell, min_y = 0.000!)
    # Centered at X = 5.35, Z = 3.70, length 1.74 m along X, width 0.84 m along Z, height 0.58 m
    tub_mesh = bpy.data.meshes.new("Bathroom_Bathtub_Mesh")
    bm = bmesh.new()
    n_seg = 40
    # Cross-section profile from inner bottom -> inner wall -> rounded rim -> outer wall -> outer flat foot
    # Each point is (radial_scale_x, radial_scale_z, y_height)
    rx_base, rz_base = 0.84, 0.41
    profile = [
        (0.0, 0.0, 0.08),      # inner floor center (handled as fan)
        (0.66, 0.56, 0.08),    # inner floor edge
        (0.75, 0.68, 0.16),    # inner lower curve
        (0.84, 0.80, 0.36),    # inner mid wall
        (0.89, 0.86, 0.54),    # inner rim lip
        (0.95, 0.94, 0.58),    # rim crest
        (1.00, 1.00, 0.54),    # outer rim
        (0.97, 0.96, 0.32),    # outer mid swell
        (0.86, 0.84, 0.10),    # outer lower curve
        (0.78, 0.74, 0.000),   # outer base foot resting on floor Y = 0.000!
    ]
    rings = []
    for sx_f, sz_f, py in profile[1:]:
        ring = []
        for k in range(n_seg):
            a = 2.0 * math.pi * (k / n_seg)
            # Superellipse n=2.5 for sculptural luxury bathtub oval
            ca, sa = math.cos(a), math.sin(a)
            px = math.copysign(abs(ca) ** 0.82, ca) * rx_base * sx_f
            pz = math.copysign(abs(sa) ** 0.82, sa) * rz_base * sz_f
            ring.append(bm.verts.new(t2b(px, py, pz)))
        rings.append(ring)

    # Connect rings
    for r_i in range(len(rings) - 1):
        r0, r1 = rings[r_i], rings[r_i + 1]
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            bm.faces.new([r0[k], r0[kn], r1[kn], r1[k]])
    # Cap inner bottom and outer bottom
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(tub_mesh)
    bm.free()
    for p in tub_mesh.polygons:
        p.use_smooth = True
    apply_box_uv(tub_mesh, 1.0)
    tub_obj = bpy.data.objects.new("Bathroom_Bathtub", tub_mesh)
    tub_obj.location = t2b(5.35, 0.000, 3.72)
    tub_obj.data.materials.append(MATERIALS["Mat_Porcelain_White"])
    register_obj(tub_obj, parent=b_grp)
    # Brushed brass tub drain inside floor of tub
    add_cyl_3("Bathroom_Tub_Drain", 5.35, 3.72, 0.078, 0.085, 0.036, 0.036, 18, "Mat_Brass_Brushed", parent=b_grp)

    # Freestanding Floor-Mounted Brushed Brass Tub Filler Spout beside tub (grounded at Y = 0.000!)
    add_cyl_3("Bathroom_TubFiller_Base", 4.35, 3.88, 0.000, 0.025, 0.055, 0.048, 18, "Mat_Brass_Brushed", bevel=0.004, parent=b_grp)
    filler_pts = [
        (4.35, 0.02, 3.88),
        (4.35, 0.78, 3.88),
        (4.38, 0.84, 3.86),
        (4.48, 0.86, 3.82),
        (4.58, 0.83, 3.78),
        (4.62, 0.78, 3.76),
    ]
    add_tube_3("Bathroom_TubFiller", filler_pts, 0.016, 12, "Mat_Brass_Brushed", parent=b_grp)

    # 2) Architectural Stone Vanity + Vessel Sink + Warm Backlit Mirror flush against East Wall (X = +6.80)
    # Z in [1.45, 2.70] — completely clear of Act 4 camera [4.05, 1.88, 2.45]!
    add_box_3("Bathroom_Vanity_Cabinet", 6.22, 6.80, 0.52, 0.82, 1.45, 2.70, "Mat_Walnut_Dark", bevel=0.010, parent=b_grp)
    add_box_3("Bathroom_Vanity_Top", 6.20, 6.80, 0.82, 0.86, 1.44, 2.71, "Mat_Marble_Arch", bevel=0.008, uv_scale=0.6, parent=b_grp)
    # Two floor-standing slim bronze support legs under front corners of vanity (0 floating!)
    add_cyl_3("Bathroom_Vanity_Leg1", 6.26, 1.50, 0.000, 0.52, 0.014, 0.014, 12, "Mat_Alum_Bronze", parent=b_grp)
    add_cyl_3("Bathroom_Vanity_Leg2", 6.26, 2.65, 0.000, 0.52, 0.014, 0.014, 12, "Mat_Alum_Bronze", parent=b_grp)
    # Sculpted oval porcelain vessel basin resting flush on vanity top Y = 0.86
    add_cyl_3("Bathroom_VesselSink_Outer", 6.48, 2.08, 0.86, 0.99, 0.19, 0.23, 28, "Mat_Porcelain_White", bevel=0.012, parent=b_grp)
    add_cyl_3("Bathroom_VesselSink_Hollow", 6.48, 2.08, 0.96, 0.995, 0.17, 0.20, 28, "Mat_Slate_Bathroom", bevel=0.004, parent=b_grp)
    # Vanity wall-mounted brass faucet
    add_tube_3("Bathroom_Vanity_Faucet", [(6.80, 1.07, 2.08), (6.58, 1.07, 2.08), (6.54, 1.04, 2.08)], 0.011, 10, "Mat_Brass_Brushed", parent=b_grp)
    # Warm Backlit Architectural Mirror mounted flush on East wall (X = 6.76..6.80, Z in [1.55, 2.60], Y in [1.18, 2.24])
    add_box_3("Bathroom_Mirror_Backlight", 6.77, 6.80, 1.20, 2.22, 1.57, 2.58, "Mat_LED_Warm", bevel=0.005, parent=b_grp)
    add_box_3("Bathroom_Mirror_Frame", 6.745, 6.775, 1.18, 2.24, 1.55, 2.60, "Mat_Alum_Bronze", bevel=0.008, parent=b_grp)
    add_box_3("Bathroom_Mirror", 6.738, 6.746, 1.20, 2.22, 1.57, 2.58, "Mat_Mirror", bevel=0.002, parent=b_grp)

    # 3) WLS4 Leak Sensor Floor Drain & Named Marker at (4.20, 0.02, 3.00)
    add_box_3("Bathroom_FloorDrain", 4.12, 4.28, 0.000, 0.004, 2.92, 3.08, "Mat_Brass_Brushed", bevel=0.001, parent=b_grp)
    make_empty_3("WLS4_Zone", 4.20, 0.02, 3.00, parent=b_grp)

    return tub_obj


# ---------------------------------------------------------------------------
# SECTION 7: 2nd Floor Mezzanine Bookshelf & Open Doorway Partition
# ---------------------------------------------------------------------------
def build_mezzanine(root_grp):
    grp = make_empty_3("Mezzanine", 0, 0, 0, parent=root_grp)
    y2 = 3.450

    # --- A. BUILT-IN ILLUMINATED BOOKSHELF STRICTLY ON WEST UPPER WALL (X = -6.78..-6.40) ---
    # NEVER intersects the 1st-floor living room fireplace wall (which is on North wall Z=-5.20, Y<=3.195)!
    bs_x0, bs_x1 = -6.79, -6.40
    bs_z0, bs_z1 = -5.12, -2.84
    bs_y0, bs_y1 = y2, 6.26
    # Back walnut panel flush against West wall
    add_box_3("Mezzanine_Bookshelf_Back", bs_x0, bs_x0 + 0.025, bs_y0, bs_y1, bs_z0, bs_z1, "Mat_Walnut_Dark", bevel=0.003, parent=grp)
    # 4 vertical walnut dividers
    for bz in (bs_z0, bs_z0 + 0.76, bs_z0 + 1.52, bs_z1):
        add_box_3(f"Mezzanine_Bookshelf_Div_{bz:.2f}", bs_x0 + 0.025, bs_x1, bs_y0, bs_y1, bz - 0.018, bz + 0.018, "Mat_Walnut_Dark", bevel=0.004, parent=grp)
    # 6 horizontal shelves + recessed warm LED strips + neat hardcover book stacks
    shelf_ys = [y2, y2 + 0.45, y2 + 0.90, y2 + 1.35, y2 + 1.80, y2 + 2.25, 6.23]
    book_mats = ["Mat_Book_1", "Mat_Book_2", "Mat_Book_3", "Mat_Book_4"]
    for idx, sy in enumerate(shelf_ys):
        add_box_3(f"Mezzanine_Bookshelf_Shelf_{idx}", bs_x0 + 0.025, bs_x1, sy, sy + 0.032, bs_z0, bs_z1, "Mat_Walnut_Dark", bevel=0.004, parent=grp)
        if idx > 0:
            add_box_3(f"Mezzanine_Bookshelf_LED_{idx}", bs_x0 + 0.04, bs_x0 + 0.065, sy - 0.008, sy, bs_z0 + 0.04, bs_z1 - 0.04, "Mat_LED_Warm", bevel=0.001, parent=grp)
        if idx < len(shelf_ys) - 1:
            # Place neat book clusters resting strictly on shelf top (sy + 0.032)
            for bay in range(3):
                bay_z0 = bs_z0 + 0.06 + bay * 0.76
                n_books = 4 + ((idx + bay) % 3)
                cur_z = bay_z0 + (0.04 if (idx + bay) % 2 == 0 else 0.14)
                for b_i in range(n_books):
                    bw = 0.032 + 0.008 * ((b_i + idx) % 3)
                    bh = 0.22 + 0.035 * ((b_i * 2 + bay) % 3)
                    bm_name = book_mats[(idx + bay + b_i) % len(book_mats)]
                    add_box_3(
                        f"Mezz_Book_{idx}_{bay}_{b_i}",
                        bs_x0 + 0.05, bs_x1 - 0.06,
                        sy + 0.032, sy + 0.032 + bh,
                        cur_z, cur_z + bw,
                        bm_name, bevel=0.003, parent=grp,
                    )
                    cur_z += bw + 0.004

    # Sleek oak reading console/bench along North Mezzanine wall (Z in [-5.18, -4.68], X in [-4.60, -1.60], grounded at Y=3.450!)
    add_box_3("Mezzanine_Console_Top", -4.60, -1.60, y2 + 0.42, y2 + 0.47, -5.18, -4.68, "Mat_Oak_Warm", bevel=0.008, parent=grp)
    add_box_3("Mezzanine_Console_LegL", -4.55, -4.48, y2, y2 + 0.42, -5.16, -4.70, "Mat_Alum_Bronze", bevel=0.004, parent=grp)
    add_box_3("Mezzanine_Console_LegR", -1.72, -1.65, y2, y2 + 0.42, -5.16, -4.70, "Mat_Alum_Bronze", bevel=0.004, parent=grp)

    # --- B. 2ND FLOOR MASTER BEDROOM PARTITION WITH WIDE OPEN DOORWAY (X = +2.60, doorway Z in [-4.40, -2.70]!) ---
    add_box_3("Wall_F2_MasterDiv_North", 2.58, 2.72, y2, 6.35, -5.20, -4.40, "Mat_Plaster_Warm", bevel=0.010, uv_scale=0.35, parent=grp)
    add_box_3("Wall_F2_MasterDiv_Header", 2.58, 2.72, y2 + 2.30, 6.35, -4.40, -2.70, "Mat_Plaster_Warm", bevel=0.008, uv_scale=0.35, parent=grp)
    # Dark oak portal casing framing the open doorway (Z in [-4.40, -2.70], Y in [3.450, 5.75])
    add_box_3("Doorway_Master_JambN", 2.56, 2.74, y2, y2 + 2.30, -4.42, -4.37, "Mat_Walnut_Dark", bevel=0.005, parent=grp)
    add_box_3("Doorway_Master_JambS", 2.56, 2.74, y2, y2 + 2.30, -2.73, -2.68, "Mat_Walnut_Dark", bevel=0.005, parent=grp)
    add_box_3("Doorway_Master_Head", 2.56, 2.74, y2 + 2.26, y2 + 2.31, -4.42, -2.68, "Mat_Walnut_Dark", bevel=0.005, parent=grp)
    # Main West partition of Master Bedroom alongside stairwell (Z in [-2.70, +4.90]) with clear interior glazing strip
    add_box_3("Wall_F2_MasterDiv_Lower", 2.58, 2.72, y2, y2 + 1.05, -2.70, 4.90, "Mat_Plaster_Warm", bevel=0.010, uv_scale=0.35, parent=grp)
    add_box_3("Wall_F2_MasterDiv_Upper", 2.58, 2.72, 5.75, 6.35, -2.70, 4.90, "Mat_Plaster_Warm", bevel=0.010, uv_scale=0.35, parent=grp)
    add_box_3("Wall_F2_MasterDiv_PillarMid", 2.58, 2.72, y2 + 1.05, 5.75, 1.80, 2.40, "Mat_Plaster_Warm", bevel=0.010, uv_scale=0.35, parent=grp)
    add_box_3("Wall_F2_MasterDiv_GlassN", 2.64, 2.66, y2 + 1.05, 5.75, -2.68, 1.80, "Mat_Glass_Clear", bevel=0.0, parent=grp)
    add_box_3("Wall_F2_MasterDiv_GlassS", 2.64, 2.66, y2 + 1.05, 5.75, 2.40, 4.88, "Mat_Glass_Clear", bevel=0.0, parent=grp)


# ---------------------------------------------------------------------------
# SECTION 8: 2nd Floor Master Bedroom (Sculptural Soft Bed, Flush Nightstands, Glass Wardrobe, Armchair)
# ---------------------------------------------------------------------------
def build_master_bedroom(root_grp):
    grp = make_empty_3("MasterBedroom", 0, 0, 0, parent=root_grp)
    y2 = 3.450

    # --- A. ACOUSTIC WOOD SLAT WALL FLUSH ON NORTH WALL (Z = -5.20 .. -5.13) ---
    add_box_3("Master_SlatBacking", 3.05, 6.55, y2, 6.33, -5.20, -5.18, "Mat_Cabinet_Matte", bevel=0.002, parent=grp)
    n_slats = 38
    for i in range(n_slats):
        sx = 3.10 + i * (3.40 / (n_slats - 1))
        add_box_3(f"Master_Slat_{i:02d}", sx - 0.020, sx + 0.020, y2, 6.33, -5.18, -5.13, "Mat_Oak_Warm", bevel=0.004, parent=grp)

    # Soft bedroom area rug under bed (Y in [3.450, 3.462])
    add_rounded_rect_3("Master_Rug", 4.80, -3.55, y2, y2 + 0.012, 3.30, 2.80, 0.25, "Mat_Textile_Cream", uv_scale=1.2, parent=grp)

    # --- B. SCULPTURAL SOFT UPHOLSTERED KING BED (Headboard FLUSH to slats at Z = -5.13, 0 mm gap!) ---
    bed_grp = make_empty_3("Master_Bed", 4.80, y2, -4.00, parent=grp)
    # 4 short dark-walnut legs grounded strictly at Y = 3.450
    for lx, lz in ((3.88, -4.92), (5.72, -4.92), (3.88, -2.92), (5.72, -2.92)):
        add_cyl_3(f"Master_Bed_Leg_{lx:.2f}_{lz:.2f}", lx, lz, y2, y2 + 0.10, 0.026, 0.032, 14, "Mat_Walnut_Dark", parent=grp)
    # Soft rounded upholstered bed base frame (Y in [3.55, 3.84], back flush against headboard)
    add_rounded_rect_3("Master_Bed_Base", 4.80, -3.90, y2 + 0.10, y2 + 0.39, 2.02, 2.14, 0.10, "Mat_Textile_Sand", uv_scale=1.5, parent=grp)
    # Plush sculptural channel-tufted rounded headboard FLUSH to slats Z = -5.13 (Z in [-5.13, -4.97])!
    # Built as 5 vertical soft-beveled upholstered cushions side by side
    for k in range(5):
        cx0 = 3.74 + k * 0.424
        cx1 = cx0 + 0.418
        add_box_3(f"Master_Headboard_Pad_{k}", cx0, cx1, y2 + 0.10, y2 + 1.24, -5.13, -4.97, "Mat_Textile_Sand", bevel=0.036, bevel_segs=3, uv_scale=1.5, parent=grp, smooth=True)
    # Mattress (rounded, soft bevel, Y in [3.80, 4.04])
    add_rounded_rect_3("Master_Bed_Mattress", 4.80, -3.92, y2 + 0.36, y2 + 0.59, 1.88, 2.04, 0.09, "Mat_Textile_Cream", uv_scale=1.6, parent=grp)
    # Sculpted Draped Duvet / Blanket (Subsurf organic loft over mattress, Y up to 4.10)
    duvet_mesh = bpy.data.meshes.new("Master_Bed_Duvet_Mesh")
    bm = bmesh.new()
    nx, nz = 18, 16
    verts_grid = []
    for iz in range(nz):
        row = []
        vz = iz / (nz - 1)
        z_world = -4.38 + vz * 1.54  # covers lower 75% of bed cleanly
        for ix in range(nx):
            vx = ix / (nx - 1)
            x_world = 3.82 + vx * 1.96
            # Drape gently over left/right & foot edges + soft natural quilt ripples
            edge_x = min(vx, 1.0 - vx)
            edge_z = 1.0 - vz
            drop = 0.0
            if edge_x < 0.09:
                drop += (0.09 - edge_x) / 0.09 * 0.22
            if edge_z < 0.08:
                drop += (0.08 - edge_z) / 0.08 * 0.20
            ripple = 0.012 * math.sin(vx * math.pi * 4.0) * math.cos(vz * math.pi * 3.0)
            y_world = (y2 + 0.635) - drop + ripple
            row.append(bm.verts.new(t2b(x_world, y_world, z_world)))
        verts_grid.append(row)
    for iz in range(nz - 1):
        for ix in range(nx - 1):
            bm.faces.new([
                verts_grid[iz][ix],
                verts_grid[iz][ix + 1],
                verts_grid[iz + 1][ix + 1],
                verts_grid[iz + 1][ix],
            ])
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.032)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(duvet_mesh)
    bm.free()
    for p in duvet_mesh.polygons:
        p.use_smooth = True
    apply_box_uv(duvet_mesh, 1.4)
    duvet_obj = bpy.data.objects.new("Master_Bed_Duvet", duvet_mesh)
    duvet_obj.data.materials.append(MATERIALS["Mat_Textile_Sand"])
    register_obj(duvet_obj, parent=grp)

    # 4 Plump Sculpted Pillows leaning softly against headboard (Subsurf-rounded ellipsoids)
    pillow_specs = [
        ("Master_Pillow_L1", 4.32, y2 + 0.72, -4.82, 0.68, 0.36, 0.16, 18.0, "Mat_Textile_Cream"),
        ("Master_Pillow_R1", 5.28, y2 + 0.72, -4.82, 0.68, 0.36, 0.16, 18.0, "Mat_Textile_Cream"),
        ("Master_Pillow_L2", 4.35, y2 + 0.68, -4.64, 0.56, 0.28, 0.14, 24.0, "Mat_Textile_Sand"),
        ("Master_Pillow_R2", 5.25, y2 + 0.68, -4.64, 0.56, 0.28, 0.14, 24.0, "Mat_Textile_Sand"),
    ]
    for pname, px, py, pz, pw, ph, pd, tilt_deg, pmat in pillow_specs:
        pmesh = bpy.data.meshes.new(pname + "_Mesh")
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=3, use_grid_fill=True)
        for v in bm.verts:
            # Plump pillow puff formula
            nx_v, ny_v, nz_v = v.co.x * 2.0, v.co.y * 2.0, v.co.z * 2.0
            puff = max(0.25, 1.0 - 0.35 * (nx_v * nx_v + nz_v * nz_v))
            v.co.x = v.co.x * pw
            v.co.y = v.co.y * pd * puff
            v.co.z = v.co.z * ph
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(pmesh)
        bm.free()
        for p in pmesh.polygons:
            p.use_smooth = True
        apply_box_uv(pmesh, 1.8)
        pobj = bpy.data.objects.new(pname, pmesh)
        pobj.location = t2b(px, py, pz)
        # Tilt backward toward headboard (+X rotation in Blender tilts top toward +Y_b = -Z_3)
        pobj.rotation_euler = Euler((math.radians(-tilt_deg), 0.0, 0.0), "XYZ")
        pobj.data.materials.append(MATERIALS[pmat])
        register_obj(pobj, parent=grp)

    # --- C. 2 NIGHTSTANDS FLUSH TO SLAT WALL (Z = -5.13, 0 mm gap!) + GROUNDED LEGS (Y = 3.450!) ---
    for tag, nx0, nx1 in (("L", 3.12, 3.68), ("R", 5.92, 6.48)):
        # Nightstand walnut cabinet body (back face strictly at Z = -5.13!)
        add_box_3(f"Master_Nightstand_{tag}", nx0, nx1, y2 + 0.18, y2 + 0.50, -5.13, -4.68, "Mat_Walnut_Dark", bevel=0.010, parent=grp)
        # Marble top tray
        add_box_3(f"Master_Nightstand_{tag}_Top", nx0, nx1, y2 + 0.50, y2 + 0.525, -5.13, -4.68, "Mat_Marble_Arch", bevel=0.005, uv_scale=0.8, parent=grp)
        # Brass drawer pull
        add_box_3(f"Master_Nightstand_{tag}_Pull", 0.5 * (nx0 + nx1) - 0.08, 0.5 * (nx0 + nx1) + 0.08, y2 + 0.36, y2 + 0.38, -4.68, -4.66, "Mat_Brass_Brushed", bevel=0.002, parent=grp)
        # 4 sturdy dark-bronze legs resting strictly at Y = 3.450!
        for lx in (nx0 + 0.04, nx1 - 0.04):
            for lz in (-5.09, -4.72):
                add_cyl_3(f"Master_Nightstand_{tag}_Leg_{lx:.2f}_{lz:.2f}", lx, lz, y2, y2 + 0.18, 0.012, 0.012, 10, "Mat_Alum_Bronze", parent=grp)

        # --- D. WALL SCONCES WITH REAL BACKPLATES FLUSH TO SLATS (Z = -5.13) ---
        sc_x = 0.5 * (nx0 + nx1)
        sc_y = y2 + 1.02
        # Brass wall canopy flush on Z = -5.13
        add_box_3(f"Master_Sconce_{tag}_Plate", sc_x - 0.045, sc_x + 0.045, sc_y - 0.06, sc_y + 0.06, -5.13, -5.11, "Mat_Brass_Brushed", bevel=0.005, parent=grp)
        # Horizontal stem arm
        add_tube_3(f"Master_Sconce_{tag}_Arm", [(sc_x, sc_y, -5.11), (sc_x, sc_y, -4.98), (sc_x, sc_y + 0.05, -4.98)], 0.009, 10, "Mat_Brass_Brushed", parent=grp)
        # Glowing frosted glass globe
        g_mesh = bpy.data.meshes.new(f"Master_Sconce_{tag}_Globe_Mesh")
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=18, v_segments=12, radius=0.075)
        bm.to_mesh(g_mesh)
        bm.free()
        for p in g_mesh.polygons:
            p.use_smooth = True
        g_obj = bpy.data.objects.new(f"Master_Sconce_{tag}_Globe", g_mesh)
        g_obj.location = t2b(sc_x, sc_y + 0.11, -4.98)
        g_obj.data.materials.append(MATERIALS["Mat_Bollard_Glow"])
        register_obj(g_obj, parent=grp)

    # --- E. GLASS-FRONT ILLUMINATED ARCHITECTURAL WARDROBE (East wall X = +6.80, Z in [-1.85, +1.85]) ---
    # Open dark-walnut carcass + illuminated shelves + smoked-glass framed doors (NOT a solid cube!)
    w_x0, w_x1 = 6.18, 6.80
    w_z0, w_z1 = -1.85, 1.85
    w_y0, w_y1 = y2, 6.28
    # Back, top, bottom, sides, internal vertical dividers
    add_box_3("Master_Wardrobe_Back", w_x1 - 0.025, w_x1, w_y0, w_y1, w_z0, w_z1, "Mat_Walnut_Dark", bevel=0.003, parent=grp)
    add_box_3("Master_Wardrobe_Base", w_x0, w_x1, w_y0, w_y0 + 0.06, w_z0, w_z1, "Mat_Walnut_Dark", bevel=0.004, parent=grp)
    add_box_3("Master_Wardrobe_Top", w_x0, w_x1, w_y1 - 0.05, w_y1, w_z0, w_z1, "Mat_Walnut_Dark", bevel=0.004, parent=grp)
    for wz in (w_z0, -0.62, 0.62, w_z1):
        add_box_3(f"Master_Wardrobe_Div_{wz:.2f}", w_x0, w_x1, w_y0, w_y1, wz - 0.018, wz + 0.018, "Mat_Walnut_Dark", bevel=0.004, parent=grp)
    # Illuminated shelves in left & right bays + brass hanging rod in center bay
    for sy in (y2 + 0.55, y2 + 1.05, y2 + 1.55, y2 + 2.05, y2 + 2.45):
        for bay_z0, bay_z1, btag in ((w_z0 + 0.02, -0.64, "N"), (0.64, w_z1 - 0.02, "S")):
            add_box_3(f"Master_Wardrobe_Shelf_{btag}_{sy:.2f}", w_x0 + 0.04, w_x1 - 0.025, sy, sy + 0.028, bay_z0, bay_z1, "Mat_Walnut_Dark", bevel=0.003, parent=grp)
            add_box_3(f"Master_Wardrobe_LED_{btag}_{sy:.2f}", w_x1 - 0.08, w_x1 - 0.04, sy - 0.008, sy, bay_z0 + 0.04, bay_z1 - 0.04, "Mat_LED_Warm", bevel=0.001, parent=grp)
    # Center bay upper shelf + brass hanging bar
    add_box_3("Master_Wardrobe_CenterShelf", w_x0 + 0.04, w_x1 - 0.025, y2 + 2.20, y2 + 2.23, -0.60, 0.60, "Mat_Walnut_Dark", bevel=0.003, parent=grp)
    add_box_3("Master_Wardrobe_CenterLED", w_x1 - 0.08, w_x1 - 0.04, y2 + 2.19, y2 + 2.20, -0.56, 0.56, "Mat_LED_Warm", bevel=0.001, parent=grp)
    add_tube_3("Master_Wardrobe_Rail", [(6.48, y2 + 2.05, -0.60), (6.48, y2 + 2.05, 0.60)], 0.012, 10, "Mat_Brass_Brushed", parent=grp)
    # 3 Smoked-Glass Aluminum-Framed Doors on front face (X = 6.18)
    for d_i, (dz0, dz1) in enumerate(((w_z0 + 0.02, -0.64), (-0.60, 0.60), (0.64, w_z1 - 0.02))):
        add_box_3(f"Master_Wardrobe_DoorGlass_{d_i}", w_x0 + 0.008, w_x0 + 0.018, w_y0 + 0.08, w_y1 - 0.07, dz0 + 0.025, dz1 - 0.025, "Mat_Glass_Smoked", bevel=0.0, parent=grp)
        # Perimeter slim bronze frames
        add_box_3(f"Master_Wardrobe_DoorF_N_{d_i}", w_x0, w_x0 + 0.028, w_y0 + 0.06, w_y1 - 0.05, dz0, dz0 + 0.028, "Mat_Alum_Bronze", bevel=0.003, parent=grp)
        add_box_3(f"Master_Wardrobe_DoorF_S_{d_i}", w_x0, w_x0 + 0.028, w_y0 + 0.06, w_y1 - 0.05, dz1 - 0.028, dz1, "Mat_Alum_Bronze", bevel=0.003, parent=grp)
        add_box_3(f"Master_Wardrobe_DoorHandle_{d_i}", w_x0 - 0.016, w_x0, y2 + 0.95, y2 + 1.35, dz0 + 0.04, dz0 + 0.055, "Mat_Brass_Brushed", bevel=0.003, parent=grp)

    # --- F. 2ND POLY HAVEN ARMCHAIR (modern_arm_chair_01) STRICTLY ON Y_floor2 = 3.450! ---
    master_chair = place_ph_model(
        "modern_arm_chair_01", "Master_Armchair",
        x3=4.45, y3_ground=y2, z3=2.35,
        rot_y_deg=155.0, scale=1.00, max_tex_res=1024, parent=grp,
    )
    # Matching small round side table WITH pedestal base grounded strictly on Y = 3.450
    add_cyl_3("Master_SideTable_Base", 5.35, 2.75, y2, y2 + 0.02, 0.16, 0.14, 24, "Mat_Alum_Bronze", bevel=0.004, parent=grp)
    add_cyl_3("Master_SideTable_Stem", 5.35, 2.75, y2 + 0.02, y2 + 0.50, 0.020, 0.020, 16, "Mat_Brass_Brushed", parent=grp)
    add_cyl_3("Master_SideTable_Top", 5.35, 2.75, y2 + 0.50, y2 + 0.53, 0.26, 0.26, 28, "Mat_Marble_Arch", bevel=0.006, parent=grp)

    return {"master_chair": master_chair}


# ---------------------------------------------------------------------------
# SECTION 9: Terrace, Open Recessed Infinity Pool, Unified Loungers, Legged Table & Real Plants
# ---------------------------------------------------------------------------
def build_terrace_and_pool(root_grp):
    grp = make_empty_3("Terrace", 0, 0, 0, parent=root_grp)

    # Strictly within X in [-7.40, +2.00], Z in [+5.00, +9.20]!
    # Pool basin opening: X in [-6.80, -0.40], Z in [+5.85, +8.75], top OPEN for Three.js water at Y = -0.05!
    # Concrete support podium down to Y = -2.40 so terrace never floats over lower ground
    add_box_3("Terrace_Foundation_North", -7.40, 2.00, -2.40, -0.22, 5.00, 5.85, "Mat_Plaster_Concrete", bevel=0.015, uv_scale=0.35, parent=grp)
    add_box_3("Terrace_Foundation_East", -0.40, 2.00, -2.40, -0.22, 5.85, 9.20, "Mat_Plaster_Concrete", bevel=0.015, uv_scale=0.35, parent=grp)
    add_box_3("Terrace_Foundation_West", -7.40, -6.80, -2.40, -0.22, 5.85, 9.20, "Mat_Plaster_Concrete", bevel=0.015, uv_scale=0.35, parent=grp)
    add_box_3("Terrace_Foundation_UnderPool", -6.80, -0.40, -2.40, -0.60, 5.85, 9.20, "Mat_Plaster_Concrete", bevel=0.015, uv_scale=0.35, parent=grp)

    # Beveled travertine terrace deck slabs (4 strictly non-overlapping pieces around pool cutout, top EXACT Y = 0.000!)
    add_box_3("Terrace_Deck_North", -7.40, 2.00, -0.22, 0.000, 5.00, 5.85, "Mat_Travertine_Deck", bevel=0.014, uv_scale=0.45, parent=grp)
    add_box_3("Terrace_Deck_East", -0.40, 2.00, -0.22, 0.000, 5.85, 9.20, "Mat_Travertine_Deck", bevel=0.014, uv_scale=0.45, parent=grp)
    add_box_3("Terrace_Deck_West", -7.40, -6.80, -0.22, 0.000, 5.85, 9.20, "Mat_Travertine_Deck", bevel=0.014, uv_scale=0.45, parent=grp)
    add_box_3("Terrace_Deck_SouthWeir", -6.80, -0.40, -0.60, -0.055, 8.75, 9.20, "Mat_Travertine_Light", bevel=0.012, uv_scale=0.45, parent=grp)

    # Recessed Infinity Pool Basin (open top! Floor at Y = -0.58, inner walls lined in dark azure-slate pool tile)
    add_box_3("Pool_Basin_Floor", -6.80, -0.40, -0.60, -0.55, 5.85, 8.75, "Mat_Pool_Tile", bevel=0.004, parent=grp)
    add_box_3("Pool_Basin_WallN", -6.80, -0.40, -0.55, 0.000, 5.85, 5.91, "Mat_Pool_Tile", bevel=0.004, parent=grp)
    add_box_3("Pool_Basin_WallE", -0.46, -0.40, -0.55, 0.000, 5.91, 8.75, "Mat_Pool_Tile", bevel=0.004, parent=grp)
    add_box_3("Pool_Basin_WallW", -6.80, -6.74, -0.55, 0.000, 5.91, 8.75, "Mat_Pool_Tile", bevel=0.004, parent=grp)
    add_box_3("Pool_Basin_WallS", -6.74, -0.46, -0.55, -0.055, 8.69, 8.75, "Mat_Pool_Tile", bevel=0.004, parent=grp)
    # Beveled limestone coping stones along North/East/West pool rims (Y in [0.000, 0.035])
    add_box_3("Pool_Coping_N", -7.02, -0.18, 0.000, 0.035, 5.65, 5.91, "Mat_Travertine_Light", bevel=0.010, parent=grp)
    add_box_3("Pool_Coping_W", -7.02, -6.74, 0.000, 0.035, 5.91, 8.85, "Mat_Travertine_Light", bevel=0.010, parent=grp)
    add_box_3("Pool_Coping_E", -0.46, -0.18, 0.000, 0.035, 5.91, 8.85, "Mat_Travertine_Light", bevel=0.010, parent=grp)
    # Underwater LED pool light strip along North basin wall
    add_box_3("Pool_Underwater_LED", -6.40, -0.80, -0.24, -0.21, 5.91, 5.925, "Mat_LED_Warm", bevel=0.002, parent=grp)
    # Named marker for Three.js animated water shader at Y = -0.05
    make_empty_3("Pool_Water_Plane", -3.60, -0.05, 7.30, parent=grp)

    # --- A. 2 UNIFIED CURVED DESIGNER SUN LOUNGERS (Single hierarchy per lounger -> 0 leg misalignment!) ---
    def build_sun_lounger(name: str, cx: float, cz: float, rot_y_deg: float):
        l_root = make_empty_3(name, cx, 0.000, cz, parent=grp)
        l_root.rotation_euler = Euler((0.0, 0.0, math.radians(rot_y_deg)), "XYZ")

        # Build ALL parts in LOCAL coordinates around (0, 0, 0) so rotation transforms frame + legs + cushion together!
        # Length = 1.94 m along local Z (head at -Z = -0.97, feet at +Z = +0.97), width = 0.72 m along local X
        # 1) 4 integrated teak legs reaching EXACT underside of the curved frame (rear legs reach backrest Y=0.63, front legs reach seat Y=0.31!)
        leg_specs = [
            (-0.31, -0.74, 0.63), (0.31, -0.74, 0.63),
            (-0.31,  0.76, 0.31), (0.31,  0.76, 0.31),
        ]
        for idx_l, (lx, lz, ly_top) in enumerate(leg_specs):
            add_box_3(f"{name}_Leg{idx_l}", lx - 0.024, lx + 0.024, 0.000, ly_top, lz - 0.024, lz + 0.024, "Mat_Teak_Outdoor", bevel=0.006, parent=l_root)
        # Mid-support legs right at the backrest hinge (Z=-0.16, Y=0.31) + longitudinal side rails tying all legs into one rock-solid frame!
        add_box_3(f"{name}_RailL", -0.33, -0.29, 0.16, 0.21, -0.74, 0.76, "Mat_Teak_Outdoor", bevel=0.005, parent=l_root)
        add_box_3(f"{name}_RailR", 0.29, 0.33, 0.16, 0.21, -0.74, 0.76, "Mat_Teak_Outdoor", bevel=0.005, parent=l_root)
        add_box_3(f"{name}_StretcherN", -0.31, 0.31, 0.16, 0.21, -0.76, -0.72, "Mat_Teak_Outdoor", bevel=0.005, parent=l_root)
        add_box_3(f"{name}_StretcherS", -0.31, 0.31, 0.16, 0.21, 0.74, 0.78, "Mat_Teak_Outdoor", bevel=0.005, parent=l_root)

        # 2) Curved ergonomic slatted teak deck & reclined backrest (built via exact 3D bmesh prism!)
        # Side rails + cushion following ergonomic S-recline profile:
        # Backrest rises from Z=-0.25 (Y=0.30) up to head Z=-0.95 (Y=0.76)
        # Seat/leg deck runs gently from Z=-0.25 (Y=0.30) to knee hump Z=+0.38 (Y=0.35) to foot Z=+0.97 (Y=0.28)
        spine_yz = [
            (0.74, -0.95),
            (0.56, -0.64),
            (0.37, -0.34),
            (0.30, -0.12),
            (0.32, 0.24),
            (0.34, 0.50),
            (0.28, 0.96),
        ]
        # Build curved teak frame shell (thickness 0.045 m) and plush cream cushion (thickness 0.075 m) directly on top!
        for part_tag, hw, y_off, thick, mat_n in (
            ("Frame", 0.35, 0.0, 0.048, "Mat_Teak_Outdoor"),
            ("Cushion", 0.33, 0.048, 0.072, "Mat_Textile_Cream"),
        ):
            mesh = bpy.data.meshes.new(f"{name}_{part_tag}_Mesh")
            bm = bmesh.new()
            # Create bottom & top spine curves
            prof_bot = [(py + y_off, pz) for (py, pz) in spine_yz]
            prof_top = [(py + y_off + thick, pz) for (py, pz) in spine_yz]
            loop_yz = prof_bot + list(reversed(prof_top))
            verts = []
            for xs in (-hw, hw):
                for py, pz in loop_yz:
                    verts.append(bm.verts.new(t2b(xs, py, pz)))
            n = len(loop_yz)
            bm.faces.new(verts[:n])
            bm.faces.new(list(reversed(verts[n:])))
            for k in range(n):
                kn = (k + 1) % n
                bm.faces.new([verts[k], verts[kn], verts[n + kn], verts[n + k]])
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bmesh.ops.bevel(
                bm, geom=list(bm.edges),
                offset=0.018 if part_tag == "Cushion" else 0.008,
                segments=3 if part_tag == "Cushion" else 2,
                profile=0.5, affect="EDGES", clamp_overlap=True,
            )
            bm.to_mesh(mesh)
            bm.free()
            for p in mesh.polygons:
                p.use_smooth = True
            apply_box_uv(mesh, 1.4)
            pobj = bpy.data.objects.new(f"{name}_{part_tag}", mesh)
            pobj.data.materials.append(MATERIALS[mat_n])
            register_obj(pobj, parent=l_root)

        # Cylindrical headrest bolster pillow resting cleanly on upper cushion
        bolster = add_cyl_3(f"{name}_Bolster", 0.0, -0.78, 0.68, 0.68, 0.068, 0.068, 18, "Mat_Textile_Sand", bevel=0.015, parent=l_root)
        # Rotate cylinder horizontally along X
        # Rebuild bolster cleanly oriented along X at (0, 0.76, -0.82)
        bpy.data.objects.remove(bolster, do_unlink=True)
        EXPORT_OBJECTS.remove(bolster)
        bmesh_b = bmesh.new()
        bmesh.ops.create_cone(bmesh_b, cap_ends=True, segments=18, radius1=0.065, radius2=0.065, depth=0.52)
        bmesh.ops.rotate(bmesh_b, verts=bmesh_b.verts, matrix=Matrix.Rotation(math.pi * 0.5, 3, "Y"))
        bmesh.ops.bevel(bmesh_b, geom=list(bmesh_b.edges), offset=0.015, segments=2, affect="EDGES", clamp_overlap=True)
        bm_bol = bpy.data.meshes.new(f"{name}_Bolster_Mesh")
        bmesh_b.to_mesh(bm_bol)
        bmesh_b.free()
        for p in bm_bol.polygons:
            p.use_smooth = True
        apply_box_uv(bm_bol, 1.5)
        bol_obj = bpy.data.objects.new(f"{name}_Bolster", bm_bol)
        bol_obj.location = t2b(0.0, 0.77, -0.82)
        bol_obj.data.materials.append(MATERIALS["Mat_Textile_Sand"])
        register_obj(bol_obj, parent=l_root)

        return l_root

    lounger1 = build_sun_lounger("Terrace_Lounger_1", cx=0.22, cz=7.45, rot_y_deg=10.0)
    lounger2 = build_sun_lounger("Terrace_Lounger_2", cx=1.42, cz=7.52, rot_y_deg=-7.0)

    # --- B. OUTDOOR SIDE TABLE WITH REAL LEGS (Strictly min_y = 0.000, NO levitation!) ---
    tx, tz = 0.82, 6.62
    t_root = make_empty_3("Terrace_SideTable", tx, 0.000, tz, parent=grp)
    # Round beveled travertine top (Y in [0.42, 0.46])
    top_obj = add_cyl_3("Terrace_SideTable_Top", 0.0, 0.0, 0.42, 0.46, 0.27, 0.27, 28, "Mat_Travertine_Light", bevel=0.008, parent=t_root)
    # 3 sturdy angled dark-bronze legs reaching ALL the way down to Y = 0.000!
    for k in range(3):
        a = math.radians(30.0 + k * 120.0)
        p_bot = (0.21 * math.cos(a), 0.000, 0.21 * math.sin(a))
        p_top = (0.14 * math.cos(a), 0.42, 0.14 * math.sin(a))
        add_tube_3(f"Terrace_SideTable_Leg{k}", [p_bot, p_top], 0.013, 10, "Mat_Alum_Bronze", parent=t_root)
    # Lower stabilizing ring connecting the 3 legs at Y = 0.14
    t_ring = [(0.185 * math.cos(2.0 * math.pi * k / 24.0), 0.14, 0.185 * math.sin(2.0 * math.pi * k / 24.0)) for k in range(25)]
    add_tube_3("Terrace_SideTable_Ring", t_ring, 0.008, 8, "Mat_Alum_Bronze", parent=t_root)

    # --- C. 2 REAL POLY HAVEN PLANTS ON TERRACE (potted_plant_02, shared mesh, ZERO grey eggs!) ---
    plant_t1 = place_ph_model(
        "potted_plant_02", "Terrace_Plant_1",
        x3=-6.92, y3_ground=0.000, z3=5.42,
        rot_y_deg=15.0, scale=1.08, decimate_ratio=0.22, max_tex_res=768, parent=grp,
    )
    plant_t2 = place_ph_model(
        "potted_plant_02", "Terrace_Plant_2",
        x3=1.46, y3_ground=0.000, z3=5.48,
        rot_y_deg=140.0, scale=1.10, decimate_ratio=0.22, max_tex_res=768, parent=grp,
    )

    return {
        "lounger1": lounger1,
        "lounger2": lounger2,
        "side_table": t_root,
        "plant_t1": plant_t1,
        "plant_t2": plant_t2,
    }


# ---------------------------------------------------------------------------
# SECTION 10: Programmatic Coordinate & Grounding Validation
# ---------------------------------------------------------------------------
def validate_scene(refs):
    print("\n" + "=" * 72)
    print("ARCHITECTURAL GEOMETRY & GROUNDING VALIDATION (Three.js Y-up coords)")
    print("=" * 72)
    bpy.context.view_layer.update()

    def report_node(label, obj_or_name):
        obj = bpy.data.objects[obj_or_name] if isinstance(obj_or_name, str) else obj_or_name
        mn, mx = get_world_bbox_3(obj)
        ey_min, ey_max = get_exact_mesh_y_bounds_3(obj)
        if mn is None:
            p = b2t(obj.matrix_world.translation)
            print(f"  [Marker] {label:26s} pos=({p.x:+.3f}, {p.y:+.3f}, {p.z:+.3f})")
            return None, None, None, None
        print(
            f"  {label:26s} X=[{mn.x:+.3f}, {mx.x:+.3f}] "
            f"Y=[{ey_min:+.3f}, {ey_max:+.3f}] Z=[{mn.z:+.3f}, {mx.z:+.3f}]"
        )
        return mn, mx, ey_min, ey_max

    # 1st floor furniture -> MUST sit on Y = 0.000 ± 0.005
    f1_checks = [
        ("Living_Sofa", refs["living"]["sofa"]),
        ("Living_Armchair", refs["living"]["armchair"]),
        ("Living_CoffeeTable", refs["living"]["coffee_table"]),
        ("Living_Plant", refs["living"]["plant_lr"]),
        ("Bathroom_Bathtub", refs["bathtub"]),
        ("Kitchen_Stool_1", refs["stools"][0]),
        ("Kitchen_Stool_2", refs["stools"][1]),
        ("Kitchen_Stool_3", refs["stools"][2]),
        ("Terrace_Lounger_1", refs["terrace"]["lounger1"]),
        ("Terrace_Lounger_2", refs["terrace"]["lounger2"]),
        ("Terrace_SideTable", refs["terrace"]["side_table"]),
        ("Terrace_Plant_1", refs["terrace"]["plant_t1"]),
        ("Terrace_Plant_2", refs["terrace"]["plant_t2"]),
    ]
    for label, obj in f1_checks:
        _, _, ey_min, _ = report_node(label, obj)
        assert abs(ey_min - 0.000) <= 0.005, f"GROUNDING FAIL {label}: min_y={ey_min:.4f} != 0.000"

    # Vase strictly on top of coffee table
    _, _, vase_min, _ = report_node("Living_Vase", refs["living"]["vase"])
    ct_top = refs["living"]["ct_top_y"]
    assert abs(vase_min - ct_top) <= 0.005, f"VASE GROUNDING FAIL: min_y={vase_min:.4f} != ct_top={ct_top:.4f}"

    # 2nd floor furniture -> MUST sit on Y = 3.450 ± 0.005
    f2_checks = [
        ("Master_Armchair", refs["master"]["master_chair"]),
        ("Master_Nightstand_L", "Master_Nightstand_L_Leg_3.16_-5.09"),
        ("Master_Nightstand_R", "Master_Nightstand_R_Leg_5.96_-5.09"),
        ("Master_Bed_Leg", "Master_Bed_Leg_3.88_-4.92"),
        ("Mezzanine_Bookshelf", "Mezzanine_Bookshelf_Back"),
    ]
    for label, obj in f2_checks:
        _, _, ey_min, _ = report_node(label, obj)
        assert abs(ey_min - 3.450) <= 0.005, f"2ND FLOOR GROUNDING FAIL {label}: min_y={ey_min:.4f} != 3.450"

    # Staircase treads smooth progression 0.265 -> 3.450
    treads = refs["treads"]
    prev_top = 0.0
    for i, tr in enumerate(treads):
        mn, mx, ey_min, ey_max = get_world_bbox_3(tr)[0], get_world_bbox_3(tr)[1], *get_exact_mesh_y_bounds_3(tr)
        expected_top = (i + 1) * (3.450 / 13.0)
        assert abs(ey_max - expected_top) <= 0.005, f"Tread {i} top {ey_max:.4f} != {expected_top:.4f}"
        assert ey_max > prev_top, f"Tread {i} not monotonically ascending"
        prev_top = ey_max
    report_node("Stair_Tread_00", treads[0])
    report_node("Stair_Tread_12", treads[-1])
    report_node("Stair_Stringer_L", "Stair_Stringer_L")
    report_node("Stair_Railing_Glass", "Stair_Railing_Glass")

    # Key architectural zones & non-intersection checks
    _, _, _, fp_max = report_node("Living_Fireplace_Wall", "Living_Fireplace_Wall")
    assert fp_max < 3.200, f"Fireplace wall {fp_max:.4f} pierces 2nd floor slab (3.200)!"
    _, _, _, kc_max = report_node("Kitchen_TallCabinet_L", "Kitchen_TallCabinet_L")
    assert kc_max <= 3.165, f"Kitchen cabinet {kc_max:.4f} hits 2nd floor slab (3.200)!"
    report_node("Living_TV_Screen", "Living_TV_Screen")
    report_node("Living_Fireplace_Burner", "Living_Fireplace_Burner")
    report_node("Kitchen_Island_TopL", "Kitchen_Island_TopL")
    report_node("MiMiPanel_Wall", "MiMiPanel_Wall")
    report_node("MiMiPanel_Mount", "MiMiPanel_Mount")
    report_node("DIN_Niche_BackWall", "DIN_Niche_BackWall")
    report_node("DIN_ORIGIN", "DIN_ORIGIN")
    report_node("Pool_Basin_Floor", "Pool_Basin_Floor")
    report_node("Pool_Water_Plane", "Pool_Water_Plane")
    report_node("WLS4_Zone", "WLS4_Zone")

    # Total geometry statistics
    total_meshes = 0
    total_tris = 0
    unique_meshes = set()
    unique_tris = 0
    for obj in EXPORT_OBJECTS:
        if obj.type == "MESH":
            total_meshes += 1
            t = sum(len(p.vertices) - 2 for p in obj.data.polygons)
            total_tris += t
            if obj.data not in unique_meshes:
                unique_meshes.add(obj.data)
                unique_tris += t
    print("-" * 72)
    print(f"VALIDATION PASSED! Mesh objects: {total_meshes} | Unique meshes: {len(unique_meshes)} | Instanced tris: {total_tris:,} | Unique tris: {unique_tris:,}")
    print("=" * 72 + "\n")
    return total_tris, unique_tris


# ---------------------------------------------------------------------------
# SECTION 11: Export Optimized Draco + WebP GLB
# ---------------------------------------------------------------------------
def export_glb():
    # Select ONLY our architectural export objects (no stray cameras/lights)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in EXPORT_OBJECTS:
        if obj.name in bpy.data.objects:
            obj.select_set(True)

    bpy.ops.export_scene.gltf(
        filepath=GLB_OUT_PATH,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=82,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_lights=False,
        export_cameras=False,
    )
    size_mb = os.path.getsize(GLB_OUT_PATH) / (1024 * 1024)
    print(f"[EXPORT] Wrote {GLB_OUT_PATH} ({size_mb:.2f} MB)")
    return size_mb


# ---------------------------------------------------------------------------
# SECTION 12: Cycles Photorealistic Verification Previews (3 Camera Angles)
# ---------------------------------------------------------------------------
def setup_preview_lighting():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 40
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 4
    scene.cycles.transparent_max_bounces = 6

    scene.render.resolution_x = 1024
    scene.render.resolution_y = 640
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0.35

    # World HDRI twilight sky (using real downloaded Poly Haven twilight_ext.hdr!)
    world = bpy.data.worlds.new("Preview_TwilightWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 0.72
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    if os.path.exists(HDRI_PATH):
        env.image = bpy.data.images.load(HDRI_PATH, check_existing=True)
    nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    # Warm dusk sun grazing across facade + interior architectural area lights
    def add_light(name, ltype, pos3, target3, energy, color, size=1.5):
        ldata = bpy.data.lights.new(name=name, type=ltype)
        ldata.energy = energy
        ldata.color = color
        if ltype == "AREA":
            ldata.size = size
        elif ltype == "POINT":
            ldata.shadow_soft_size = size
        elif ltype == "SUN":
            ldata.angle = math.radians(3.5)
        lobj = bpy.data.objects.new(name, ldata)
        bpy.context.scene.collection.objects.link(lobj)
        lobj.location = t2b(*pos3)
        if target3 is not None:
            direction = t2b(*target3) - lobj.location
            lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        return lobj

    # Soft golden-hour twilight directional sun
    add_light("Prev_Sun", "SUN", (16.0, 14.0, 18.0), (0.0, 1.5, 0.0), 1.4, (1.0, 0.88, 0.74))
    # Interior warm tungsten architectural lighting (2900K)
    add_light("Prev_Living_Main", "AREA", (-3.2, 5.9, -0.5), (-3.2, 0.0, -0.5), 420.0, (1.0, 0.85, 0.68), size=3.2)
    add_light("Prev_Living_Fire", "POINT", (-3.2, 0.62, -4.95), None, 65.0, (1.0, 0.52, 0.18), size=0.25)
    add_light("Prev_Kitchen_Island", "AREA", (4.7, 3.05, -2.6), (4.7, 0.8, -2.6), 240.0, (1.0, 0.87, 0.72), size=1.8)
    add_light("Prev_Stairwell", "AREA", (1.9, 5.8, 0.0), (1.9, 1.5, 0.0), 260.0, (1.0, 0.88, 0.74), size=1.8)
    add_light("Prev_Bathroom", "AREA", (4.9, 3.0, 3.0), (4.9, 0.5, 3.0), 220.0, (1.0, 0.90, 0.78), size=1.8)
    add_light("Prev_Master", "AREA", (4.8, 6.0, -1.5), (4.8, 3.5, -2.0), 280.0, (1.0, 0.84, 0.66), size=2.6)
    add_light("Prev_DIN", "AREA", (4.5, -0.35, 2.3), (4.5, -1.5, 1.6), 160.0, (0.92, 0.96, 1.0), size=2.2)
    add_light("Prev_Pool_Fill", "AREA", (-3.6, 2.2, 7.6), (-3.6, -0.2, 7.2), 140.0, (0.72, 0.86, 1.0), size=3.0)


def render_preview(filename: str, cam_pos3, look_at3, fov_deg: float = 42.0):
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new(name=filename + "_Cam")
    cam_data.sensor_fit = "VERTICAL"  # Match Three.js vertical FOV 1:1!
    cam_data.lens_unit = "FOV"
    cam_data.angle = math.radians(fov_deg)
    cam_data.clip_start = 0.05
    cam_data.clip_end = 250.0
    cam_obj = bpy.data.objects.new(filename + "_CamObj", cam_data)
    scene.collection.objects.link(cam_obj)

    cam_obj.location = t2b(*cam_pos3)
    direction = t2b(*look_at3) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    scene.camera = cam_obj
    out_path = os.path.join(PREVIEW_DIR, filename)
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)
    print(f"[PREVIEW] Rendered {out_path}")

    bpy.data.objects.remove(cam_obj, do_unlink=True)
    bpy.data.cameras.remove(cam_data)


# ---------------------------------------------------------------------------
# MAIN BUILD PIPELINE
# ---------------------------------------------------------------------------
def main():
    reset_scene()
    build_materials()

    villa_root = make_empty_3("Villa_Root", 0.0, 0.0, 0.0)

    build_landscape(villa_root)
    build_structure(villa_root)
    treads = build_staircase(villa_root)
    living_refs = build_living_room(villa_root)
    stools = build_kitchen(villa_root)
    bathtub = build_mimipanel_wall_and_bathroom(villa_root)
    build_mezzanine(villa_root)
    master_refs = build_master_bedroom(villa_root)
    terrace_refs = build_terrace_and_pool(villa_root)

    total_tris, unique_tris = validate_scene({
        "treads": treads,
        "living": living_refs,
        "stools": stools,
        "bathtub": bathtub,
        "master": master_refs,
        "terrace": terrace_refs,
    })

    size_mb = export_glb()

    # Render 3 visual inspection previews matching Three.js vertical FOV (Act 1 hero cutaway, Act 2 living room, Staircase close-up)
    setup_preview_lighting()
    render_preview("preview_villa_act1.png", cam_pos3=(10.2, 4.6, 15.8), look_at3=(0.0, 2.0, 0.2), fov_deg=42.0)
    render_preview("preview_villa_act2.png", cam_pos3=(-0.4, 2.15, 7.2), look_at3=(-2.8, 1.75, -1.4), fov_deg=44.0)
    render_preview("preview_villa_stairs.png", cam_pos3=(-1.6, 2.35, 5.4), look_at3=(1.85, 2.10, -0.4), fov_deg=42.0)

    print(f"[SUMMARY] villa.glb={size_mb:.2f} MB | instanced_tris={total_tris:,} | unique_tris={unique_tris:,}")


if __name__ == "__main__":
    main()
