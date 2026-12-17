#!/usr/bin/env python3
"""
MiMiSmart 3D v2 — Industrial CAD Hardware Builder (Blender 5.3.1)

Generates 3 production-optimized Draco + WebP GLB assets:
  1. public/models/din_cabinet.glb
  2. public/models/mimipanel_suite.glb
  3. public/models/wls4_podium.glb

And renders 3 1024x640 Cycles studio inspection previews:
  - assets-src/preview_din.png
  - assets-src/preview_panel.png
  - assets-src/preview_wls4.png

Coordinate convention:
  All builder functions accept glTF / Three.js Y-up coordinates (x, y, z):
    +X = right, +Y = up, +Z = front (towards camera)
  Internal helper `bvec(x, y, z)` converts to Blender Z-up: (x, -z, y).
  Export uses `export_yup=True`, so every coordinate lands at exact (x, y, z) in Three.js.
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PUBLIC_MODELS = os.path.join(ROOT_DIR, "public", "models")
ASSETS_SRC = os.path.join(ROOT_DIR, "assets-src")
POLYHAVEN_TEX = os.path.join(ASSETS_SRC, "polyhaven", "textures")
HDRI_PATH = os.path.join(ROOT_DIR, "public", "hdri", "interior_warm.hdr")

os.makedirs(PUBLIC_MODELS, exist_ok=True)
os.makedirs(ASSETS_SRC, exist_ok=True)


# =============================================================================
# COORDINATE & SCENE HELPERS
# =============================================================================

def bvec(x: float, y: float, z: float) -> Vector:
    """Convert Three.js/glTF Y-up (x, y, z) to Blender Z-up (x, -z, y)."""
    return Vector((x, -z, y))


def reset_scene():
    """Start from a clean empty scene with Cycles available."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0
    # Ensure Cycles addon is registered
    try:
        bpy.ops.preferences.addon_enable(module="cycles")
    except Exception:
        pass
    return scene


def link_obj(obj, parent=None):
    bpy.context.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def make_empty(name: str, loc_gltf=(0.0, 0.0, 0.0), parent=None):
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_type = 'PLAIN_AXES'
    obj.empty_display_size = 0.05
    obj.location = bvec(*loc_gltf)
    return link_obj(obj, parent)


def finalize_mesh(
    name: str,
    bm: bmesh.types.BMesh,
    mat=None,
    loc_gltf=(0.0, 0.0, 0.0),
    parent=None,
    smooth: bool = True,
    weighted_normals: bool = True,
):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    if smooth:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = bvec(*loc_gltf)
    if mat is not None:
        if isinstance(mat, (list, tuple)):
            for m in mat:
                obj.data.materials.append(m)
        else:
            obj.data.materials.append(mat)
    link_obj(obj, parent)

    if smooth and weighted_normals and len(mesh.polygons) > 6:
        mod = obj.modifiers.new(name="WeightedNormal", type='WEIGHTED_NORMAL')
        mod.weight = 50
        mod.keep_sharp = False
    return obj


def add_box_uvs(bm: bmesh.types.BMesh, scale: float = 1.0):
    """Tri-planar cubic UV projection in bmesh for clean PBR texture mapping."""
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


# =============================================================================
# MATERIAL HELPERS (Principled PBR + PolyHaven 2K->1K WebP-friendly textures)
# =============================================================================

def hex_to_linear(hex_str: str):
    h = hex_str.lstrip('#')
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0

    def s2l(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return (s2l(r), s2l(g), s2l(b), 1.0)


def make_pbr_mat(
    name: str,
    color_hex: str,
    metallic: float = 0.0,
    roughness: float = 0.4,
    coat: float = 0.0,
    coat_roughness: float = 0.1,
    alpha: float = 1.0,
    emission_hex: str = None,
    emission_strength: float = 0.0,
    ior: float = 1.45,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_to_linear(color_hex)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "IOR" in bsdf.inputs:
        bsdf.inputs["IOR"].default_value = ior
    if "Coat Weight" in bsdf.inputs and coat > 0.0:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        if hasattr(mat, "blend_method"):
            mat.blend_method = 'BLEND'
    if emission_hex and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = hex_to_linear(emission_hex)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def load_resized_image(path: str, colorspace: str, max_res: int = 1024):
    """Load an image, resize in-memory to max_res to respect GLB budget, pack it."""
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = colorspace
    if img.size[0] > max_res or img.size[1] > max_res:
        img.scale(max_res, max_res)
    img.pack()
    return img


def make_textured_pbr_mat(
    name: str,
    diff_path: str,
    rough_path: str,
    nor_path: str,
    uv_scale=(1.0, 1.0),
    tint_hex: str = None,
    tint_factor: float = 0.0,
    brightness_mult: float = 1.0,
    rough_mult: float = 1.0,
    normal_strength: float = 0.6,
    metallic: float = 0.0,
    coat: float = 0.0,
    max_res: int = 1024,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs and coat > 0.0:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.15

    tex_coord = nodes.new("ShaderNodeTexCoord")
    mapping = nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
    links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])

    # Diffuse
    img_diff = load_resized_image(diff_path, "sRGB", max_res=max_res)
    tex_diff = nodes.new("ShaderNodeTexImage")
    tex_diff.image = img_diff
    links.new(mapping.outputs["Vector"], tex_diff.inputs["Vector"])

    col_out = tex_diff.outputs["Color"]
    if brightness_mult != 1.0:
        hsv = nodes.new("ShaderNodeHueSaturation")
        hsv.inputs["Value"].default_value = brightness_mult
        hsv.inputs["Saturation"].default_value = 0.92
        links.new(col_out, hsv.inputs["Color"])
        col_out = hsv.outputs["Color"]

    if tint_hex and tint_factor > 0.0:
        mix = nodes.new("ShaderNodeMix")
        mix.data_type = 'RGBA'
        mix.blend_type = 'MIX'
        mix.inputs["Factor"].default_value = tint_factor
        mix.inputs[7].default_value = hex_to_linear(tint_hex)
        links.new(col_out, mix.inputs[6])
        col_out = mix.outputs[2]

    links.new(col_out, bsdf.inputs["Base Color"])

    # Roughness
    img_rough = load_resized_image(rough_path, "Non-Color", max_res=max_res)
    tex_rough = nodes.new("ShaderNodeTexImage")
    tex_rough.image = img_rough
    links.new(mapping.outputs["Vector"], tex_rough.inputs["Vector"])

    if rough_mult != 1.0:
        math_node = nodes.new("ShaderNodeMath")
        math_node.operation = 'MULTIPLY'
        math_node.use_clamp = True
        math_node.inputs[1].default_value = rough_mult
        links.new(tex_rough.outputs["Color"], math_node.inputs[0])
        links.new(math_node.outputs["Value"], bsdf.inputs["Roughness"])
    else:
        links.new(tex_rough.outputs["Color"], bsdf.inputs["Roughness"])

    # Normal GL
    img_nor = load_resized_image(nor_path, "Non-Color", max_res=max_res)
    tex_nor = nodes.new("ShaderNodeTexImage")
    tex_nor.image = img_nor
    links.new(mapping.outputs["Vector"], tex_nor.inputs["Vector"])

    nor_map = nodes.new("ShaderNodeNormalMap")
    nor_map.inputs["Strength"].default_value = normal_strength
    links.new(tex_nor.outputs["Color"], nor_map.inputs["Color"])
    links.new(nor_map.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


# =============================================================================
# CAD BMESH GEOMETRY PRIMITIVES
# =============================================================================

def bm_add_beveled_box(
    bm: bmesh.types.BMesh,
    center_gltf,
    size_gltf,
    bevel: float = 0.0,
    segments: int = 2,
    mat_idx: int = 0,
):
    """Add a beveled box in glTF coords (w, h, d) centered at center_gltf."""
    w, h, d = size_gltf
    cx, cy, cz = center_gltf
    mat = Matrix.Translation(bvec(cx, cy, cz)) @ Matrix.Diagonal((w, d, h, 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    verts = ret["verts"]
    vset = set(verts)
    edges = [e for e in bm.edges if e.verts[0] in vset and e.verts[1] in vset]
    faces = [f for f in bm.faces if all(v in vset for v in f.verts)]
    for f in faces:
        f.material_index = mat_idx

    if bevel > 0.0:
        max_b = min(w, h, d) * 0.45
        b = min(bevel, max_b)
        res = bmesh.ops.bevel(
            bm,
            geom=edges,
            offset=b,
            offset_type='OFFSET',
            segments=segments,
            profile=0.5,
            affect='EDGES',
            clamp_overlap=True,
        )
        for f in res["faces"]:
            f.material_index = mat_idx


def bm_add_cylinder(
    bm: bmesh.types.BMesh,
    center_gltf,
    radius: float,
    length: float,
    axis: str = 'Y',
    segments: int = 24,
    bevel: float = 0.0,
    bevel_segs: int = 2,
    mat_idx: int = 0,
    cap_ends: bool = True,
):
    """Add a cylinder centered at center_gltf aligned along glTF axis 'X', 'Y', or 'Z'."""
    if axis == 'Y':
        # glTF +Y == Blender +Z (default cylinder axis)
        rot = Matrix.Identity(4)
    elif axis == 'X':
        rot = Matrix.Rotation(math.pi / 2.0, 4, 'Y')
    elif axis == 'Z':
        rot = Matrix.Rotation(math.pi / 2.0, 4, 'X')
    else:
        raise ValueError(axis)

    xform = Matrix.Translation(bvec(*center_gltf)) @ rot
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=cap_ends,
        cap_tris=False,
        segments=segments,
        radius1=radius,
        radius2=radius,
        depth=length,
        matrix=xform,
    )
    verts = ret["verts"]
    vset = set(verts)
    faces = [f for f in bm.faces if all(v in vset for v in f.verts)]
    for f in faces:
        f.material_index = mat_idx

    if bevel > 0.0 and cap_ends:
        # Bevel only the two cap rim edge loops
        cap_edges = []
        for e in bm.edges:
            if e.verts[0] in vset and e.verts[1] in vset:
                if len(e.link_faces) == 2:
                    # Cap face has >= segments verts, side face has 4
                    if any(len(lf.verts) > 4 for lf in e.link_faces):
                        cap_edges.append(e)
        if cap_edges:
            res = bmesh.ops.bevel(
                bm,
                geom=cap_edges,
                offset=min(bevel, radius * 0.4, length * 0.4),
                offset_type='OFFSET',
                segments=bevel_segs,
                profile=0.5,
                affect='EDGES',
                clamp_overlap=True,
            )
            for f in res["faces"]:
                f.material_index = mat_idx


def bm_add_lathe(
    bm: bmesh.types.BMesh,
    profile_rz,
    center_gltf,
    axis: str = 'Y',
    segments: int = 36,
    mat_idx: int = 0,
    close_bottom: bool = False,
    close_top: bool = False,
):
    """
    Revolve a 2D profile [(r, h), ...] around the given glTF axis ('Y', 'X', or 'Z').
    h is along the axis centered at center_gltf.
    """
    if axis == 'Y':
        rot = Matrix.Identity(4)
    elif axis == 'X':
        rot = Matrix.Rotation(math.pi / 2.0, 4, 'Y')
    elif axis == 'Z':
        rot = Matrix.Rotation(math.pi / 2.0, 4, 'X')
    else:
        raise ValueError(axis)
    xform = Matrix.Translation(bvec(*center_gltf)) @ rot

    rings = []
    for (r, h) in profile_rz:
        if r <= 1e-6:
            v = bm.verts.new(xform @ Vector((0.0, 0.0, h)))
            rings.append([v])
        else:
            ring = []
            for s in range(segments):
                ang = 2.0 * math.pi * s / segments
                co = xform @ Vector((r * math.cos(ang), r * math.sin(ang), h))
                ring.append(bm.verts.new(co))
            rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        if len(r0) == 1 and len(r1) == 1:
            continue
        elif len(r0) == 1:
            c = r0[0]
            for s in range(segments):
                f = bm.faces.new((c, r1[s], r1[(s + 1) % segments]))
                f.material_index = mat_idx
        elif len(r1) == 1:
            c = r1[0]
            for s in range(segments):
                f = bm.faces.new((r0[s], c, r0[(s + 1) % segments]))
                f.material_index = mat_idx
        else:
            for s in range(segments):
                sn = (s + 1) % segments
                f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
                f.material_index = mat_idx

    if close_bottom and len(rings[0]) > 2:
        f = bm.faces.new(list(reversed(rings[0])))
        f.material_index = mat_idx
    if close_top and len(rings[-1]) > 2:
        f = bm.faces.new(rings[-1])
        f.material_index = mat_idx


def rounded_rect_2d(w: float, h: float, r: float, corner_segs: int = 8):
    """Return CCW 2D points (x, y) for a rounded rectangle centered at (0, 0)."""
    r = min(r, w * 0.48, h * 0.48)
    hw, hh = w * 0.5, h * 0.5
    corners = [
        (hw - r, hh - r, 0.0, math.pi * 0.5),
        (-hw + r, hh - r, math.pi * 0.5, math.pi),
        (-hw + r, -hh + r, math.pi, math.pi * 1.5),
        (hw - r, -hh + r, math.pi * 1.5, math.pi * 2.0),
    ]
    pts = []
    for (cx, cy, a0, a1) in corners:
        for i in range(corner_segs + 1):
            a = a0 + (a1 - a0) * (i / corner_segs)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def bm_add_rounded_plate(
    bm: bmesh.types.BMesh,
    center_gltf,
    w: float,
    h: float,
    depth: float,
    corner_r: float,
    chamfer: float = 0.003,
    corner_segs: int = 8,
    mat_idx: int = 0,
    chamfer_front: bool = True,
    chamfer_back: bool = True,
):
    """
    Create a true CNC-milled rounded-rectangle plate facing glTF +Z (depth along Z).
    Includes crisp machined 45° front/back chamfers without bevel pinch artifacts!
    """
    cx, cy, cz = center_gltf
    hd = depth * 0.5
    cf = min(chamfer, depth * 0.42, corner_r * 0.5) if chamfer_front else 0.0
    cb = min(chamfer, depth * 0.42, corner_r * 0.5) if chamfer_back else 0.0

    # Build z-slices from back (-hd) to front (+hd)
    slices = []
    if cb > 1e-5:
        slices.append((-hd, cb))
        slices.append((-hd + cb, 0.0))
    else:
        slices.append((-hd, 0.0))

    if cf > 1e-5:
        slices.append((hd - cf, 0.0))
        slices.append((hd, cf))
    else:
        slices.append((hd, 0.0))

    rings = []
    for (dz, inset) in slices:
        pts = rounded_rect_2d(w - 2.0 * inset, h - 2.0 * inset, max(0.001, corner_r - inset), corner_segs)
        ring = [bm.verts.new(bvec(cx + px, cy + py, cz + dz)) for (px, py) in pts]
        rings.append(ring)

    n = len(rings[0])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(n):
            sn = (s + 1) % n
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.material_index = mat_idx

    # Back & front caps
    f_back = bm.faces.new(list(reversed(rings[0])))
    f_back.material_index = mat_idx
    f_front = bm.faces.new(rings[-1])
    f_front.material_index = mat_idx


def bm_add_rounded_hollow_frame(
    bm: bmesh.types.BMesh,
    center_gltf,
    outer_w: float,
    outer_h: float,
    inner_w: float,
    inner_h: float,
    depth: float,
    outer_r: float,
    inner_r: float,
    chamfer: float = 0.003,
    corner_segs: int = 8,
    mat_idx: int = 0,
):
    """True CNC-milled rounded rectangular bezel frame with open center window."""
    cx, cy, cz = center_gltf
    hd = depth * 0.5
    cf = min(chamfer, depth * 0.4, (outer_w - inner_w) * 0.25)

    # Outer rings: back, back-chamfer, front-chamfer, front
    outer_slices = [
        (-hd, cf * 0.6),
        (-hd + cf * 0.6, 0.0),
        (hd - cf, 0.0),
        (hd, cf),
    ]
    outer_rings = []
    for (dz, inset) in outer_slices:
        pts = rounded_rect_2d(outer_w - 2 * inset, outer_h - 2 * inset, max(0.001, outer_r - inset), corner_segs)
        outer_rings.append([bm.verts.new(bvec(cx + px, cy + py, cz + dz)) for (px, py) in pts])

    # Inner rings: back, front-chamfer, front
    inner_slices = [
        (-hd, 0.0),
        (hd - cf * 0.6, 0.0),
        (hd, -cf * 0.6),  # bevel outward into bezel
    ]
    inner_rings = []
    for (dz, inset) in inner_slices:
        pts = rounded_rect_2d(inner_w - 2 * inset, inner_h - 2 * inset, max(0.001, inner_r - inset), corner_segs)
        inner_rings.append([bm.verts.new(bvec(cx + px, cy + py, cz + dz)) for (px, py) in pts])

    n = len(outer_rings[0])
    # Stitch outer wall
    for i in range(len(outer_rings) - 1):
        r0, r1 = outer_rings[i], outer_rings[i + 1]
        for s in range(n):
            sn = (s + 1) % n
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.material_index = mat_idx

    # Stitch inner wall (reversed winding so normals face inward)
    for i in range(len(inner_rings) - 1):
        r0, r1 = inner_rings[i], inner_rings[i + 1]
        for s in range(n):
            sn = (s + 1) % n
            f = bm.faces.new((r0[sn], r0[s], r1[s], r1[sn]))
            f.material_index = mat_idx

    # Stitch front bezel ring (outer_rings[-1] to inner_rings[-1])
    ro, ri = outer_rings[-1], inner_rings[-1]
    for s in range(n):
        sn = (s + 1) % n
        f = bm.faces.new((ro[s], ro[sn], ri[sn], ri[s]))
        f.material_index = mat_idx

    # Stitch back face ring (inner_rings[0] to outer_rings[0])
    ro, ri = outer_rings[0], inner_rings[0]
    for s in range(n):
        sn = (s + 1) % n
        f = bm.faces.new((ri[s], ri[sn], ro[sn], ro[s]))
        f.material_index = mat_idx


def create_uv_screen_plane(
    name: str,
    center_gltf,
    w: float,
    h: float,
    mat,
    parent=None,
    threejs_canvas_uv: bool = True,
):
    """
    Create a flat rectangular screen/faceplate facing glTF +Z.
    When `threejs_canvas_uv=True`, sets Blender UVs so exported glTF TEXCOORD_0
    matches THREE.PlaneGeometry exactly:
      bottom-left (-w/2, -h/2) -> TEXCOORD_0 = (0, 0)
      bottom-right(+w/2, -h/2) -> TEXCOORD_0 = (1, 0)
      top-right   (+w/2, +h/2) -> TEXCOORD_0 = (1, 1)
      top-left    (-w/2, +h/2) -> TEXCOORD_0 = (0, 1)
    Directly compatible with Three.js CanvasTexture (flipY=true) and MIMIPANEL_HIT_ZONES!
    """
    bm = bmesh.new()
    hw, hh = w * 0.5, h * 0.5
    # Facing glTF +Z (Blender -Y): CCW when looking from +Z towards -Z
    v_bl = bm.verts.new(bvec(-hw, -hh, 0.0))
    v_br = bm.verts.new(bvec(+hw, -hh, 0.0))
    v_tr = bm.verts.new(bvec(+hw, +hh, 0.0))
    v_tl = bm.verts.new(bvec(-hw, +hh, 0.0))
    face = bm.faces.new((v_bl, v_br, v_tr, v_tl))
    uv_layer = bm.loops.layers.uv.verify()

    # Blender glTF exporter outputs v_gltf = 1.0 - v_blender.
    # So for v_gltf = 0 at bottom and v_gltf = 1 at top, set v_blender = 1 at bottom, 0 at top.
    if threejs_canvas_uv:
        uvs = [(0.0, 1.0), (1.0, 1.0), (1.0, 0.0), (0.0, 0.0)]
    else:
        uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]

    for loop, uv in zip(face.loops, uvs):
        loop[uv_layer].uv = uv

    return finalize_mesh(
        name,
        bm,
        mat=mat,
        loc_gltf=center_gltf,
        parent=parent,
        smooth=False,
        weighted_normals=False,
    )


def create_tube_from_points(
    name: str,
    polylines_gltf,
    radius: float,
    mat,
    parent=None,
    bevel_res: int = 4,
    curve_res: int = 8,
):
    """Build smooth 3D tubular curves (wires / CAN bus) and convert to mesh."""
    curve_data = bpy.data.curves.new(name + "_curve", type='CURVE')
    curve_data.dimensions = '3D'
    curve_data.resolution_u = curve_res
    curve_data.bevel_depth = radius
    curve_data.bevel_resolution = bevel_res
    curve_data.use_fill_caps = True

    for pts in polylines_gltf:
        spline = curve_data.splines.new('BEZIER')
        spline.bezier_points.add(len(pts) - 1)
        for idx, pt in enumerate(pts):
            bp = spline.bezier_points[idx]
            bp.co = bvec(*pt)
            bp.handle_left_type = 'AUTO'
            bp.handle_right_type = 'AUTO'

    curve_obj = bpy.data.objects.new(name, curve_data)
    curve_obj.data.materials.append(mat)
    link_obj(curve_obj, parent)

    # Convert curve to mesh cleanly so Draco compresses it well
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = curve_obj.evaluated_get(depsgraph)
    mesh = bpy.data.meshes.new_from_object(eval_obj)
    mesh.name = name
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()

    bpy.data.objects.remove(curve_obj, do_unlink=True)
    bpy.data.curves.remove(curve_data, do_unlink=True)

    mesh_obj = bpy.data.objects.new(name, mesh)
    link_obj(mesh_obj, parent)
    return mesh_obj


def bm_add_phillips_screw(bm: bmesh.types.BMesh, center_gltf, radius=0.0085, depth=0.006, mat_idx=0):
    """3D turned brass terminal screw with dome bevel and cross-head Phillips slot."""
    # Screw head cylinder facing +Z
    bm_add_cylinder(
        bm,
        center_gltf=center_gltf,
        radius=radius,
        length=depth,
        axis='Z',
        segments=14,
        bevel=radius * 0.22,
        bevel_segs=1,
        mat_idx=mat_idx,
    )
    # Recessed dark cross slot simulated by slight raised 4-quadrant rim or dark slot bars
    cx, cy, cz = center_gltf
    slot_w = radius * 0.24
    slot_l = radius * 1.25
    slot_z = cz + depth * 0.5 + 0.0004
    bm_add_beveled_box(bm, (cx, cy, slot_z), (slot_l, slot_w, 0.0012), bevel=0.0, mat_idx=mat_idx + 1)
    bm_add_beveled_box(bm, (cx, cy, slot_z), (slot_w, slot_l, 0.0012), bevel=0.0, mat_idx=mat_idx + 1)


def bm_add_hex_nut(bm: bmesh.types.BMesh, center_gltf, radius: float, length: float, axis='X', mat_idx=0):
    """Chamfered 6-sided hexagonal plumbing union nut or locknut."""
    bm_add_cylinder(
        bm,
        center_gltf=center_gltf,
        radius=radius,
        length=length,
        axis=axis,
        segments=6,
        bevel=min(radius * 0.14, length * 0.22),
        bevel_segs=1,
        mat_idx=mat_idx,
    )


# =============================================================================
# GLB EXPORT & CYCLES STUDIO PREVIEW
# =============================================================================

def export_glb(filepath: str):
    """Export current scene to Draco + WebP GLB per v2 spec."""
    # Deselect cameras/lights if any exist
    for obj in list(bpy.data.objects):
        if obj.type in ('CAMERA', 'LIGHT'):
            bpy.data.objects.remove(obj, do_unlink=True)

    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format='GLB',
        export_yup=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format='WEBP',
        export_image_quality=85,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials='EXPORT',
    )
    size_mb = os.path.getsize(filepath) / (1024.0 * 1024.0)
    print(f"[EXPORT] {os.path.basename(filepath)} -> {size_mb:.3f} MB")
    return size_mb


def setup_studio_render(
    scene,
    cam_pos_gltf,
    target_gltf,
    lens_mm: float = 42.0,
    hdri_strength: float = 1.15,
    bg_color=(0.14, 0.16, 0.19),
    samples: int = 40,
):
    """Configure clean Cycles studio lighting + HDRI + denoiser for 1024x640 preview."""
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.025
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 4
    scene.cycles.transparent_max_bounces = 4

    scene.render.resolution_x = 1024
    scene.render.resolution_y = 640
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'

    scene.view_settings.view_transform = 'AgX'
    try:
        scene.view_settings.look = 'AgX - Medium High Contrast'
    except Exception:
        scene.view_settings.look = 'None'
    scene.view_settings.exposure = 0.25

    # World HDRI (visible in reflections/lighting, soft neutral architectural gradient to camera)
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    mix_s = nt.nodes.new("ShaderNodeMixShader")
    lp = nt.nodes.new("ShaderNodeLightPath")

    bg_env = nt.nodes.new("ShaderNodeBackground")
    bg_env.inputs["Strength"].default_value = hdri_strength
    if os.path.exists(HDRI_PATH):
        env_tex = nt.nodes.new("ShaderNodeTexEnvironment")
        env_tex.image = bpy.data.images.load(HDRI_PATH, check_existing=True)
        nt.links.new(env_tex.outputs["Color"], bg_env.inputs["Color"])
    else:
        bg_env.inputs["Color"].default_value = (0.6, 0.65, 0.72, 1.0)

    bg_cam = nt.nodes.new("ShaderNodeBackground")
    bg_cam.inputs["Color"].default_value = (*bg_color, 1.0)
    bg_cam.inputs["Strength"].default_value = 1.0

    nt.links.new(lp.outputs["Is Camera Ray"], mix_s.inputs["Fac"])
    nt.links.new(bg_env.outputs["Background"], mix_s.inputs[1])
    nt.links.new(bg_cam.outputs["Background"], mix_s.inputs[2])
    nt.links.new(mix_s.outputs["Shader"], out.inputs["Surface"])

    # Camera
    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = lens_mm
    cam_data.clip_start = 0.02
    cam_data.clip_end = 100.0
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    cam_obj.location = bvec(*cam_pos_gltf)
    direction = bvec(*target_gltf) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    link_obj(cam_obj)
    scene.camera = cam_obj

    # 3-Point Studio Area Lights
    def add_area(name, pos, look_at, energy, size, color):
        ld = bpy.data.lights.new(name, type='AREA')
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        lo.location = bvec(*pos)
        lo.rotation_euler = (bvec(*look_at) - lo.location).to_track_quat('-Z', 'Y').to_euler()
        link_obj(lo)
        return lo

    cx, cy, cz = target_gltf
    add_area("KeyLight", (cx + 1.8, cy + 1.9, cz + 2.4), target_gltf, 160.0, 1.6, (1.0, 0.96, 0.90))
    add_area("FillLight", (cx - 2.1, cy + 0.9, cz + 1.8), target_gltf, 75.0, 2.0, (0.86, 0.92, 1.0))
    add_area("RimLight", (cx + 0.2, cy + 2.2, cz - 1.5), target_gltf, 95.0, 1.5, (1.0, 0.94, 0.86))


def render_preview(filepath: str):
    bpy.context.scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)
    print(f"[PREVIEW] Rendered {os.path.basename(filepath)}")


# =============================================================================
# MODEL 1: DIN CABINET (public/models/din_cabinet.glb)
# =============================================================================

def build_din_cabinet():
    print("\n=== Building Model 1: din_cabinet.glb ===")
    scene = reset_scene()

    # Materials
    mat_cab_shell = make_pbr_mat("Cab_Steel_Anthracite", "#2E3644", metallic=0.62, roughness=0.36, coat=0.15)
    mat_cab_gasket = make_pbr_mat("Cab_Rubber_Gasket", "#1A1E24", metallic=0.0, roughness=0.78)
    mat_backplate = make_pbr_mat("Cab_Galvanized_Backplate", "#9AA5B4", metallic=0.84, roughness=0.30)
    mat_din_rail = make_pbr_mat("DIN_Steel_TH35", "#C4CDD8", metallic=0.92, roughness=0.22)
    mat_duct = make_pbr_mat("Cable_Duct_Slate", "#435064", metallic=0.05, roughness=0.44)
    mat_led_bar = make_pbr_mat("Cab_LedBar_Diffuser", "#F0F6FF", metallic=0.0, roughness=0.18, emission_hex="#E6F2FF", emission_strength=2.6)
    mat_chrome = make_pbr_mat("Hardware_Chrome", "#D6DDE6", metallic=0.96, roughness=0.16)
    mat_door_glass = make_pbr_mat("Cab_Smoked_Glass", "#243040", metallic=0.05, roughness=0.06, coat=0.6, alpha=0.22)

    # Module materials
    mat_mod_body = make_pbr_mat("DIN_Mod_Housing", "#28303E", metallic=0.14, roughness=0.36, coat=0.12)
    mat_mod_nose = make_pbr_mat("DIN_Mod_FrontNose", "#343F52", metallic=0.18, roughness=0.32, coat=0.18)
    mat_mod_latch = make_pbr_mat("DIN_Latch_Amber", "#D49B35", metallic=0.15, roughness=0.42)
    mat_brass_screw = make_pbr_mat("Terminal_Brass_Screw", "#D8A94B", metallic=0.92, roughness=0.22)
    mat_screw_slot = make_pbr_mat("Terminal_Screw_Slot", "#2B2214", metallic=0.5, roughness=0.6)
    mat_term_green = make_pbr_mat("Terminal_Phoenix_Green", "#1B8F5A", metallic=0.05, roughness=0.38)
    mat_face_base = make_pbr_mat("DIN_Faceplate_Base", "#1E2532", metallic=0.22, roughness=0.28, coat=0.25)

    # CM9 PCB & Electronics materials
    mat_pcb_fr4 = make_pbr_mat("CM9_PCB_Emerald", "#0B5C3B", metallic=0.15, roughness=0.28, coat=0.45)
    mat_pcb_gold = make_pbr_mat("CM9_PCB_ENIG_Gold", "#E5BC5B", metallic=0.96, roughness=0.18)
    mat_ic_epoxy = make_pbr_mat("CM9_IC_Epoxy", "#1A1E26", metallic=0.08, roughness=0.34)
    mat_relay_blue = make_pbr_mat("CM9_Relay_Body", "#1C3558", metallic=0.08, roughness=0.32, coat=0.2)
    mat_cap_sleeve = make_pbr_mat("CM9_Cap_Sleeve", "#1A2233", metallic=0.15, roughness=0.26, coat=0.3)
    mat_lightguide = make_pbr_mat("CM9_Acrylic_Lightguide", "#DCEEFF", metallic=0.0, roughness=0.12, coat=0.5, alpha=0.62, emission_hex="#4FD8EB", emission_strength=0.65)
    mat_led_green = make_pbr_mat("LED_Emerald", "#10B981", metallic=0.0, roughness=0.15, emission_hex="#10B981", emission_strength=3.0)
    mat_led_amber = make_pbr_mat("LED_Amber", "#F59E0B", metallic=0.0, roughness=0.15, emission_hex="#F59E0B", emission_strength=2.6)
    mat_led_cyan = make_pbr_mat("LED_Cyan", "#22D3EE", metallic=0.0, roughness=0.15, emission_hex="#22D3EE", emission_strength=2.8)

    # Wire colors
    mat_wire_brown = make_pbr_mat("Wire_L_Brown", "#7C4524", metallic=0.05, roughness=0.42)
    mat_wire_blue = make_pbr_mat("Wire_N_Blue", "#2563EB", metallic=0.05, roughness=0.42)
    mat_wire_pe = make_pbr_mat("Wire_PE_YellowGreen", "#65A30D", metallic=0.05, roughness=0.42)
    mat_wire_red = make_pbr_mat("Wire_24V_Red", "#DC2626", metallic=0.05, roughness=0.40)
    mat_wire_orange = make_pbr_mat("Wire_DALI_Orange", "#EA580C", metallic=0.05, roughness=0.40)
    mat_can_spine = make_pbr_mat("CAN_Bus_Spine_Mat", "#22D3EE", metallic=0.1, roughness=0.22, emission_hex="#22D3EE", emission_strength=2.2)

    # Cabinet dimensions: 1.72 x 2.05 x 0.42 m centered at (0, 0, 0)
    CAB_W, CAB_H, CAB_D = 1.72, 2.05, 0.42
    WALL_T = 0.036

    # -------------------------------------------------------------------------
    # 1. Cabinet Enclosure Shell (Cabinet_Body)
    # -------------------------------------------------------------------------
    bm_cab = bmesh.new()
    # Back wall
    bm_add_beveled_box(bm_cab, (0.0, 0.0, -CAB_D / 2 + 0.015), (CAB_W, CAB_H, 0.030), bevel=0.010, segments=2, mat_idx=0)
    # Left & Right walls
    bm_add_beveled_box(bm_cab, (-CAB_W / 2 + WALL_T / 2, 0.0, 0.0), (WALL_T, CAB_H, CAB_D), bevel=0.012, segments=3, mat_idx=0)
    bm_add_beveled_box(bm_cab, (CAB_W / 2 - WALL_T / 2, 0.0, 0.0), (WALL_T, CAB_H, CAB_D), bevel=0.012, segments=3, mat_idx=0)
    # Top & Bottom walls
    bm_add_beveled_box(bm_cab, (0.0, CAB_H / 2 - WALL_T / 2, 0.0), (CAB_W, WALL_T, CAB_D), bevel=0.012, segments=3, mat_idx=0)
    bm_add_beveled_box(bm_cab, (0.0, -CAB_H / 2 + WALL_T / 2, 0.0), (CAB_W, WALL_T, CAB_D), bevel=0.012, segments=3, mat_idx=0)

    # Front stepped gasket lip + black rubber seal around door opening
    gasket_z = CAB_D / 2 - 0.014
    bm_add_beveled_box(bm_cab, (-CAB_W / 2 + WALL_T + 0.008, 0.0, gasket_z), (0.016, CAB_H - 2 * WALL_T, 0.018), bevel=0.003, mat_idx=1)
    bm_add_beveled_box(bm_cab, (CAB_W / 2 - WALL_T - 0.008, 0.0, gasket_z), (0.016, CAB_H - 2 * WALL_T, 0.018), bevel=0.003, mat_idx=1)
    bm_add_beveled_box(bm_cab, (0.0, CAB_H / 2 - WALL_T - 0.008, gasket_z), (CAB_W - 2 * WALL_T, 0.016, 0.018), bevel=0.003, mat_idx=1)
    bm_add_beveled_box(bm_cab, (0.0, -CAB_H / 2 + WALL_T + 0.008, gasket_z), (CAB_W - 2 * WALL_T, 0.016, 0.018), bevel=0.003, mat_idx=1)

    # Top M25 cable entry glands (6 glands along top roof)
    for gx in [-0.55, -0.35, -0.15, 0.15, 0.35, 0.55]:
        bm_add_hex_nut(bm_cab, (gx, CAB_H / 2 + 0.010, -0.05), 0.024, 0.020, axis='Y', mat_idx=1)
        bm_add_cylinder(bm_cab, (gx, CAB_H / 2 + 0.028, -0.05), 0.018, 0.022, axis='Y', segments=14, bevel=0.004, mat_idx=1)

    # 3 Hinge barrels fixed to cabinet left edge at x = -0.84, z = +0.20
    for hy in [-0.70, 0.0, 0.70]:
        bm_add_cylinder(bm_cab, (-0.84, hy - 0.022, 0.20), 0.013, 0.040, axis='Y', segments=14, bevel=0.002, mat_idx=2)
        bm_add_beveled_box(bm_cab, (-0.848, hy - 0.022, 0.184), (0.018, 0.036, 0.024), bevel=0.002, mat_idx=2)

    # Door strike latch plate on right rim
    bm_add_beveled_box(bm_cab, (CAB_W / 2 - WALL_T - 0.010, 0.0, 0.175), (0.020, 0.095, 0.022), bevel=0.003, mat_idx=2)

    finalize_mesh("Cabinet_Body", bm_cab, mat=[mat_cab_shell, mat_cab_gasket, mat_chrome])

    # -------------------------------------------------------------------------
    # 2. Internal Galvanized Perforated Mounting Backplate (Cabinet_Backplate)
    # -------------------------------------------------------------------------
    bm_bp = bmesh.new()
    bp_z = -0.160
    bm_add_beveled_box(bm_bp, (0.0, 0.0, bp_z), (1.56, 1.88, 0.012), bevel=0.003, segments=2, mat_idx=0)
    # Side flanged stiffening lips
    bm_add_beveled_box(bm_bp, (-0.775, 0.0, bp_z + 0.012), (0.012, 1.86, 0.026), bevel=0.002, mat_idx=0)
    bm_add_beveled_box(bm_bp, (0.775, 0.0, bp_z + 0.012), (0.012, 1.86, 0.026), bevel=0.002, mat_idx=0)
    # 4 corner mounting standoffs & bolts
    for sx in [-0.73, 0.73]:
        for sy in [-0.89, 0.89]:
            bm_add_hex_nut(bm_bp, (sx, sy, bp_z + 0.012), 0.018, 0.014, axis='Z', mat_idx=1)
    # Recessed dark perforation slots along left/right columns & center band for authentic industrial grid
    for sx in [-0.745, -0.715, 0.715, 0.745]:
        for iy in range(-14, 15):
            bm_add_beveled_box(bm_bp, (sx, iy * 0.060, bp_z + 0.0065), (0.011, 0.028, 0.003), bevel=0.001, mat_idx=2)
    for ix in range(-10, 11):
        for sy in [0.64, 0.19, -0.22, -0.65]:
            bm_add_beveled_box(bm_bp, (ix * 0.064, sy, bp_z + 0.0065), (0.026, 0.010, 0.003), bevel=0.001, mat_idx=2)

    finalize_mesh("Cabinet_Backplate", bm_bp, mat=[mat_backplate, mat_chrome, mat_cab_gasket])

    # -------------------------------------------------------------------------
    # 3. Top Internal LED Service Light Bar (Cabinet_LedBar)
    # -------------------------------------------------------------------------
    bm_led = bmesh.new()
    led_y = CAB_H / 2 - WALL_T - 0.022
    led_z = 0.118
    bm_add_beveled_box(bm_led, (0.0, led_y + 0.006, led_z), (1.44, 0.018, 0.036), bevel=0.004, mat_idx=0)
    bm_add_beveled_box(bm_led, (0.0, led_y - 0.005, led_z), (1.38, 0.010, 0.024), bevel=0.003, mat_idx=1)
    finalize_mesh("Cabinet_LedBar", bm_led, mat=[mat_chrome, mat_led_bar])

    # -------------------------------------------------------------------------
    # 4. Two Real TH35 Omega-Profile DIN Rails with Longitudinal Oval Slots (DIN_Rails)
    # -------------------------------------------------------------------------
    TOP_RAIL_Y = 0.41
    BOT_RAIL_Y = -0.43
    RAIL_BACK_Z = -0.154
    RAIL_SEAT_Z = -0.118  # Front hat surface where DIN modules clip on

    bm_rails = bmesh.new()
    for ry in [TOP_RAIL_Y, BOT_RAIL_Y]:
        rail_len = 1.44
        # Upper and lower mounting lips of omega profile (hat flanges)
        bm_add_beveled_box(bm_rails, (0.0, ry + 0.044, RAIL_SEAT_Z - 0.003), (rail_len, 0.018, 0.006), bevel=0.0015, mat_idx=0)
        bm_add_beveled_box(bm_rails, (0.0, ry - 0.044, RAIL_SEAT_Z - 0.003), (rail_len, 0.018, 0.006), bevel=0.0015, mat_idx=0)
        # Side walls of omega channel
        bm_add_beveled_box(bm_rails, (0.0, ry + 0.035, (RAIL_BACK_Z + RAIL_SEAT_Z) * 0.5), (rail_len, 0.006, 0.036), bevel=0.001, mat_idx=0)
        bm_add_beveled_box(bm_rails, (0.0, ry - 0.035, (RAIL_BACK_Z + RAIL_SEAT_Z) * 0.5), (rail_len, 0.006, 0.036), bevel=0.001, mat_idx=0)
        # Center web split into solid bridges around TRUE 3D open longitudinal oval slots!
        num_slots = 18
        seg_w = rail_len / num_slots
        slot_w = seg_w * 0.56
        slot_h = 0.022
        web_z = RAIL_BACK_Z + 0.004
        # Top and bottom continuous margins of the center web
        bm_add_beveled_box(bm_rails, (0.0, ry + 0.022, web_z), (rail_len, 0.022, 0.006), bevel=0.001, mat_idx=0)
        bm_add_beveled_box(bm_rails, (0.0, ry - 0.022, web_z), (rail_len, 0.022, 0.006), bevel=0.001, mat_idx=0)
        # Vertical bridges between oval slots
        for i in range(num_slots + 1):
            bx = -rail_len / 2 + i * seg_w
            bw = (seg_w - slot_w) if (0 < i < num_slots) else (seg_w - slot_w) * 0.5
            shift = 0.0 if (0 < i < num_slots) else (bw * 0.5 if i == 0 else -bw * 0.5)
            bm_add_beveled_box(bm_rails, (bx + shift, ry, web_z), (bw, slot_h + 0.004, 0.006), bevel=0.001, mat_idx=0)

        # Heavy DIN End-Clamp brackets at both ends of rail
        for ex in [-0.706, 0.706]:
            bm_add_beveled_box(bm_rails, (ex, ry, RAIL_SEAT_Z + 0.028), (0.026, 0.135, 0.072), bevel=0.004, mat_idx=1)
            bm_add_cylinder(bm_rails, (ex, ry, RAIL_SEAT_Z + 0.064), 0.008, 0.008, axis='Z', segments=12, bevel=0.002, mat_idx=2)

    finalize_mesh("DIN_Rails", bm_rails, mat=[mat_din_rail, mat_mod_body, mat_brass_screw])

    # -------------------------------------------------------------------------
    # 5. Three Slotted Cable Ducts with Comb Teeth & Snap-On Covers (Cable_Ducts)
    # -------------------------------------------------------------------------
    DUCT_YS = [0.835, -0.010, -0.845]
    DUCT_LEN = 1.48
    DUCT_H = 0.108
    DUCT_D = 0.125
    DUCT_Z0 = -0.154

    bm_ducts = bmesh.new()
    for dy in DUCT_YS:
        # Back spine
        bm_add_beveled_box(bm_ducts, (0.0, dy, DUCT_Z0 + 0.004), (DUCT_LEN, DUCT_H, 0.008), bevel=0.001, mat_idx=0)
        # Comb teeth (зубцы гребёнки) along top and bottom sidewalls — clearly visible around wires!
        n_teeth = 44
        pitch = DUCT_LEN / n_teeth
        tooth_w = pitch * 0.50
        for i in range(n_teeth):
            tx = -DUCT_LEN / 2 + (i + 0.5) * pitch
            # Top & bottom comb fingers projecting forward past the cover reveal
            bm_add_beveled_box(bm_ducts, (tx, dy + DUCT_H / 2 - 0.006, DUCT_Z0 + DUCT_D * 0.52), (tooth_w, 0.012, DUCT_D * 0.94), bevel=0.002, segments=1, mat_idx=0)
            bm_add_beveled_box(bm_ducts, (tx, dy - DUCT_H / 2 + 0.006, DUCT_Z0 + DUCT_D * 0.52), (tooth_w, 0.012, DUCT_D * 0.94), bevel=0.002, segments=1, mat_idx=0)
        # Snap-on front cover (stepped inset height so upper & lower comb teeth stay clearly readable!)
        cover_z = DUCT_Z0 + DUCT_D - 0.004
        bm_add_beveled_box(bm_ducts, (0.0, dy, cover_z), (DUCT_LEN - 0.008, DUCT_H - 0.022, 0.010), bevel=0.003, segments=2, mat_idx=1)
        # Subtle longitudinal stiffening grooves on duct cover
        for gy in [-0.022, 0.0, 0.022]:
            bm_add_beveled_box(bm_ducts, (0.0, dy + gy, cover_z + 0.0055), (DUCT_LEN - 0.03, 0.0045, 0.002), bevel=0.0008, mat_idx=0)

    # Vertical side cable duct risers inside left/right edges
    for vx in [-0.735, 0.735]:
        bm_add_beveled_box(bm_ducts, (vx, 0.0, DUCT_Z0 + 0.048), (0.056, 1.56, 0.092), bevel=0.004, mat_idx=1)

    finalize_mesh("Cable_Ducts", bm_ducts, mat=[mat_duct, mat_cab_shell])

    # -------------------------------------------------------------------------
    # 6. Seven Industrial MiMiSmart CAD DIN Modules
    # -------------------------------------------------------------------------
    MOD_H = 0.460
    MOD_D = 0.228  # From RAIL_SEAT_Z (-0.118) forward to +0.110 (well inside door at +0.20!)
    NOSE_H = 0.264

    # Layout matching hardware.ts dinUnits exactly:
    # Top rail: cm9(4), gw5x2(2), dali2(2), rs485(2) -> 10 units
    # Bot rail: rhx8(4), dmd4(3), psu24(3) -> 10 units
    def layout_rail(specs, rail_y):
        usable_w = 1.36
        gap = 0.018
        total_u = sum(s[1] for s in specs)
        unit_w = (usable_w - gap * (len(specs) - 1)) / total_u
        cur = -usable_w / 2.0
        out = []
        for (name, units, wire_mat) in specs:
            w = unit_w * units
            cx = cur + w * 0.5
            cur += w + gap
            out.append({"name": name, "units": units, "x": cx, "y": rail_y, "w": w, "wire_mat": wire_mat})
        return out

    top_specs = [
        ("CM9", 4, mat_wire_red),
        ("GW5X2", 2, mat_wire_blue),
        ("DALI2", 2, mat_wire_orange),
        ("RS485", 2, mat_wire_pe),
    ]
    bot_specs = [
        ("RHX8", 4, mat_wire_brown),
        ("DMD4", 3, mat_wire_orange),
        ("PSU24", 3, mat_wire_red),
    ]
    all_mods = layout_rail(top_specs, TOP_RAIL_Y) + layout_rail(bot_specs, BOT_RAIL_Y)

    def add_terminal_blocks(bm, w, z_deck, mat_body_i, mat_screw_i, mat_slot_i, num_cols):
        """Add deep recessed top & bottom terminal blocks with barrier fins + 3D brass Phillips screws."""
        span = w * 0.84
        for sign in (1.0, -1.0):
            ty = sign * 0.178
            # Terminal recess block backing
            bm_add_beveled_box(bm, (0.0, ty, z_deck), (w - 0.014, 0.088, 0.078), bevel=0.004, mat_idx=mat_body_i)
            # Molded inter-terminal barrier fins
            for i in range(num_cols + 1):
                fx = -span * 0.5 - (span / max(1, num_cols)) * 0.5 + i * (span / max(1, num_cols)) if num_cols > 1 else 0.0
                if num_cols > 1:
                    step = span / num_cols
                    fx = -span * 0.5 + i * step
                bm_add_beveled_box(bm, (fx, ty + sign * 0.004, z_deck + 0.042), (0.006, 0.082, 0.026), bevel=0.0015, mat_idx=mat_body_i)
            # 3D Brass Phillips Screws
            for c in range(num_cols):
                sx = -span * 0.5 + (c + 0.5) * (span / num_cols)
                bm_add_phillips_screw(bm, (sx, ty, z_deck + 0.042), radius=0.009, depth=0.007, mat_idx=mat_screw_i)
                # Wire entry cage hole visual recess on top/bottom edge
                bm_add_beveled_box(bm, (sx, sign * 0.224, z_deck + 0.018), (0.015, 0.010, 0.020), bevel=0.001, mat_idx=mat_slot_i)

    # Build the 6 standard DIN modules first (Mod_GW5X2 .. Mod_PSU24)
    for m in all_mods:
        if m["name"] == "CM9":
            continue
        mod_node = make_empty(f"Mod_{m['name']}", (m["x"], m["y"], RAIL_SEAT_Z))
        w = m["w"]
        bm = bmesh.new()
        # Mat indices: 0=body, 1=nose, 2=latch, 3=brass_screw, 4=screw_slot, 5=chrome, 6=led_green, 7=led_cyan
        # 1. Rear DIN mounting skirt (z: -0.018 to +0.072) with stepped shoulder
        bm_add_beveled_box(bm, (0.0, 0.0, 0.028), (w, MOD_H, 0.092), bevel=0.007, segments=2, mat_idx=0)
        # 2. Spring-loaded DIN pull-tab latch protruding slightly at bottom
        bm_add_beveled_box(bm, (0.0, -MOD_H * 0.5 - 0.014, 0.004), (min(0.068, w * 0.32), 0.030, 0.018), bevel=0.003, mat_idx=2)
        bm_add_beveled_box(bm, (0.0, -MOD_H * 0.5 - 0.022, 0.004), (min(0.036, w * 0.16), 0.010, 0.010), bevel=0.001, mat_idx=4)

        # 3. Mid stepped shoulder deck (z: 0.072 to 0.148) with terminal bays top & bottom
        bm_add_beveled_box(bm, (0.0, 0.0, 0.112), (w - 0.008, 0.300, 0.084), bevel=0.006, segments=2, mat_idx=0)
        num_cols = max(4, m["units"] * 2)
        add_terminal_blocks(bm, w, z_deck=0.104, mat_body_i=0, mat_screw_i=3, mat_slot_i=4, num_cols=num_cols)

        # 4. Side cooling louver slots on upper/lower shoulders
        for sign in (1.0, -1.0):
            for s in range(5):
                lx = -w * 0.36 + s * (w * 0.72 / 4.0)
                bm_add_beveled_box(bm, (lx, sign * 0.140, 0.156), (w * 0.11, 0.010, 0.006), bevel=0.001, mat_idx=4)

        # 5. Stepped 45mm front plastron nose (z: 0.148 to 0.228) with crisp CNC bevels
        bm_add_rounded_plate(
            bm,
            (0.0, 0.0, 0.188),
            w - 0.010,
            NOSE_H,
            0.080,
            corner_r=0.012,
            chamfer=0.006,
            corner_segs=5,
            mat_idx=1,
        )
        # Subtle metallic accent trim bar near top of nose
        bm_add_beveled_box(bm, (0.0, NOSE_H * 0.5 - 0.012, 0.228), (w - 0.036, 0.006, 0.004), bevel=0.001, mat_idx=5)

        # Recessed acrylic LED indicator lenses along upper row
        n_leds = 6 if m["units"] <= 3 else 8
        for li in range(n_leds):
            lx = -w * 0.34 + (li / max(1, n_leds - 1)) * (w * 0.68)
            mat_i = 6 if li == 0 else 7
            bm_add_cylinder(bm, (lx, NOSE_H * 0.5 - 0.026, 0.229), 0.0055, 0.004, axis='Z', segments=10, mat_idx=mat_i)

        finalize_mesh(
            f"Body_{m['name']}",
            bm,
            mat=[mat_mod_body, mat_mod_nose, mat_mod_latch, mat_brass_screw, mat_screw_slot, mat_chrome, mat_led_green, mat_led_cyan],
            parent=mod_node,
        )

        # Separate clean [0..1] UV Faceplate mesh for Three.js silkscreen CanvasTexture
        create_uv_screen_plane(
            f"Face_{m['name']}",
            center_gltf=(0.0, -0.008, MOD_D + 0.0015),
            w=w - 0.026,
            h=NOSE_H - 0.048,
            mat=mat_face_base,
            parent=mod_node,
            threejs_canvas_uv=True,
        )

    # -------------------------------------------------------------------------
    # 7. Flagship CM9 / CUARM5M 4-Layer Exploded View Assembly
    #    Mod_CM9 -> CM9_Base, CM9_Pcb, CM9_Lightguide, CM9_Cover (+ Face_CM9)
    # -------------------------------------------------------------------------
    cm9 = all_mods[0]
    cw = cm9["w"]  # 0.522 m
    mod_cm9 = make_empty("Mod_CM9", (cm9["x"], cm9["y"], RAIL_SEAT_Z))

    # --- Layer 0: CM9_Base (Rear DIN housing, latch clip, standoffs, side vents) ---
    bm_base = bmesh.new()
    # Back floor plate
    bm_add_beveled_box(bm_base, (0.0, 0.0, 0.016), (cw, MOD_H, 0.036), bevel=0.006, segments=2, mat_idx=0)
    # Perimeter side walls forming hollow electronics cavity
    bm_add_beveled_box(bm_base, (-cw / 2 + 0.012, 0.0, 0.056), (0.024, MOD_H, 0.095), bevel=0.005, mat_idx=0)
    bm_add_beveled_box(bm_base, (cw / 2 - 0.012, 0.0, 0.056), (0.024, MOD_H, 0.095), bevel=0.005, mat_idx=0)
    bm_add_beveled_box(bm_base, (0.0, MOD_H / 2 - 0.012, 0.056), (cw, 0.024, 0.095), bevel=0.005, mat_idx=0)
    bm_add_beveled_box(bm_base, (0.0, -MOD_H / 2 + 0.012, 0.056), (cw, 0.024, 0.095), bevel=0.005, mat_idx=0)
    # DIN pull-tab latch clip at bottom
    bm_add_beveled_box(bm_base, (0.0, -MOD_H * 0.5 - 0.015, 0.005), (0.074, 0.032, 0.018), bevel=0.003, mat_idx=1)
    # 4 Brass PCB mounting standoffs inside cavity
    for sx in [-cw * 0.42, cw * 0.42]:
        for sy in [-0.165, 0.165]:
            bm_add_hex_nut(bm_base, (sx, sy, 0.062), 0.013, 0.056, axis='Z', mat_idx=2)
    # Side cooling fins on outer flanks of CM9_Base
    for side in (-1.0, 1.0):
        for fi in range(-4, 5):
            bm_add_beveled_box(bm_base, (side * (cw / 2 + 0.001), fi * 0.038, 0.062), (0.006, 0.014, 0.060), bevel=0.001, mat_idx=3)

    cm9_base_obj = finalize_mesh(
        "CM9_Base",
        bm_base,
        mat=[mat_mod_body, mat_mod_latch, mat_brass_screw, mat_screw_slot],
        loc_gltf=(0.0, 0.0, 0.0),
        parent=mod_cm9,
    )

    # --- Layer 1: CM9_Pcb (Multilayer Emerald PCB + QFP ARM Cortex-M3 + 32 Gull-Wing Pins + 4 Relays + 6 Caps + RJ45 + Quartz + SMD + Green Terminals) ---
    cm9_pcb_node = make_empty("CM9_Pcb", (0.0, 0.0, 0.094), parent=mod_cm9)
    bm_pcb = bmesh.new()
    # Mat indices:
    # 0=pcb_fr4, 1=pcb_gold, 2=ic_epoxy, 3=chrome(pins/rj45/caps/quartz), 4=relay_blue,
    # 5=cap_sleeve, 6=term_green, 7=brass_screw, 8=screw_slot, 9=led_green, 10=led_amber, 11=led_cyan
    pcb_w, pcb_h, pcb_t = cw - 0.044, MOD_H - 0.056, 0.010

    # Multilayer FR4 emerald board with chamfered edges
    bm_add_rounded_plate(bm_pcb, (0.0, 0.0, 0.0), pcb_w, pcb_h, pcb_t, corner_r=0.010, chamfer=0.002, corner_segs=4, mat_idx=0)

    # 4 Gold-plated ENIG corner mounting pads & screws
    for sx in [-cw * 0.42, cw * 0.42]:
        for sy in [-0.165, 0.165]:
            bm_add_cylinder(bm_pcb, (sx, sy, pcb_t * 0.5 + 0.001), 0.013, 0.002, axis='Z', segments=14, mat_idx=1)
            bm_add_cylinder(bm_pcb, (sx, sy, pcb_t * 0.5 + 0.004), 0.007, 0.005, axis='Z', segments=12, bevel=0.001, mat_idx=3)

    # Decorative subtle 3D copper/gold bus trace paths on PCB surface
    for ty in [-0.085, -0.072, 0.078, 0.091]:
        bm_add_beveled_box(bm_pcb, (-0.01, ty, pcb_t * 0.5 + 0.0008), (pcb_w * 0.72, 0.004, 0.0012), bevel=0.0, mat_idx=1)
    for tx in [-0.14, -0.04, 0.06, 0.14]:
        bm_add_beveled_box(bm_pcb, (tx, 0.0, pcb_t * 0.5 + 0.0008), (0.004, pcb_h * 0.55, 0.0012), bevel=0.0, mat_idx=1)

    # 3D QFP ARM Cortex-M3 MCU centered at (-0.025, 0.012) with 32 gull-wing bent metallic pins!
    mcu_x, mcu_y = -0.025, 0.012
    mcu_s = 0.084
    mcu_z = pcb_t * 0.5 + 0.008
    bm_add_beveled_box(bm_pcb, (mcu_x, mcu_y, mcu_z), (mcu_s, mcu_s, 0.013), bevel=0.003, segments=2, mat_idx=2)
    # Subtle laser-etched silver die center emblem & pin-1 gold dot
    bm_add_beveled_box(bm_pcb, (mcu_x, mcu_y, mcu_z + 0.007), (mcu_s * 0.48, mcu_s * 0.48, 0.001), bevel=0.0003, mat_idx=3)
    bm_add_cylinder(bm_pcb, (mcu_x - mcu_s * 0.34, mcu_y + mcu_s * 0.34, mcu_z + 0.007), 0.005, 0.0015, axis='Z', segments=10, mat_idx=1)

    # 32 Sculpted Gull-Wing Leads (8 per side: shoulder out -> angled knee down -> flat solder foot on pad)
    for side in range(4):
        for p in range(8):
            off = -0.0315 + p * (0.063 / 7.0)
            # Local coords along outward normal (r) and tangent (t)
            segs = [
                (mcu_s * 0.5 + 0.004, 0.0085, 0.008, 0.003),  # horizontal shoulder
                (mcu_s * 0.5 + 0.009, 0.0050, 0.003, 0.008),  # vertical/angled leg drop
                (mcu_s * 0.5 + 0.013, 0.0015, 0.008, 0.0025), # flat gull-wing solder foot
            ]
            for (r_dist, z_rel, r_len, z_thk) in segs:
                if side == 0:    # +X
                    px, py, sx, sy = mcu_x + r_dist, mcu_y + off, r_len, 0.0042
                elif side == 1:  # -X
                    px, py, sx, sy = mcu_x - r_dist, mcu_y + off, r_len, 0.0042
                elif side == 2:  # +Y
                    px, py, sx, sy = mcu_x + off, mcu_y + r_dist, 0.0042, r_len
                else:            # -Y
                    px, py, sx, sy = mcu_x + off, mcu_y - r_dist, 0.0042, r_len
                bm_add_beveled_box(bm_pcb, (px, py, pcb_t * 0.5 + z_rel), (sx, sy, z_thk), bevel=0.0005, mat_idx=3)
            # Gold solder pad under each foot
            pad_r = mcu_s * 0.5 + 0.014
            if side == 0:
                bm_add_beveled_box(bm_pcb, (mcu_x + pad_r, mcu_y + off, pcb_t * 0.5 + 0.0005), (0.010, 0.0052, 0.001), mat_idx=1)
            elif side == 1:
                bm_add_beveled_box(bm_pcb, (mcu_x - pad_r, mcu_y + off, pcb_t * 0.5 + 0.0005), (0.010, 0.0052, 0.001), mat_idx=1)
            elif side == 2:
                bm_add_beveled_box(bm_pcb, (mcu_x + off, mcu_y + pad_r, pcb_t * 0.5 + 0.0005), (0.0052, 0.010, 0.001), mat_idx=1)
            else:
                bm_add_beveled_box(bm_pcb, (mcu_x + off, mcu_y - pad_r, pcb_t * 0.5 + 0.0005), (0.0052, 0.010, 0.001), mat_idx=1)

    # 4 Industrial Power Relays (right column, beveled blue/dark housings)
    for ri in range(4):
        rx = 0.148
        ry = -0.095 + ri * 0.062
        bm_add_beveled_box(bm_pcb, (rx, ry, pcb_t * 0.5 + 0.022), (0.072, 0.048, 0.042), bevel=0.004, segments=2, mat_idx=4)
        bm_add_beveled_box(bm_pcb, (rx, ry, pcb_t * 0.5 + 0.0435), (0.056, 0.026, 0.002), bevel=0.0005, mat_idx=3)

    # 6 Turned Aluminum Electrolytic Capacitors with rounded tops + shrink sleeves
    cap_coords = [
        (-0.165, 0.088, 0.017, 0.036),
        (-0.122, 0.088, 0.017, 0.036),
        (-0.165, 0.040, 0.015, 0.032),
        (-0.122, 0.040, 0.015, 0.032),
        (0.064, 0.088, 0.016, 0.034),
        (0.064, 0.042, 0.016, 0.034),
    ]
    for (cx_c, cy_c, rad, ch) in cap_coords:
        # Outer shrink sleeve cylinder
        bm_add_cylinder(bm_pcb, (cx_c, cy_c, pcb_t * 0.5 + ch * 0.48), rad, ch * 0.92, axis='Z', segments=18, bevel=0.002, mat_idx=5)
        # Exposed brushed aluminum dome top with cross score lines
        bm_add_cylinder(bm_pcb, (cx_c, cy_c, pcb_t * 0.5 + ch * 0.94), rad * 0.88, ch * 0.10, axis='Z', segments=18, bevel=0.002, mat_idx=3)
        bm_add_beveled_box(bm_pcb, (cx_c, cy_c, pcb_t * 0.5 + ch), (rad * 1.2, 0.0018, 0.001), mat_idx=8)
        bm_add_beveled_box(bm_pcb, (cx_c, cy_c, pcb_t * 0.5 + ch), (0.0018, rad * 1.2, 0.001), mat_idx=8)

    # Shielded RJ45 Ethernet Jack (bottom-left of PCB) with stainless EMI shield + green/amber LEDs + gold pins
    rj_x, rj_y = -0.145, -0.065
    bm_add_beveled_box(bm_pcb, (rj_x, rj_y, pcb_t * 0.5 + 0.026), (0.072, 0.066, 0.050), bevel=0.003, segments=2, mat_idx=3)
    # Recessed dark port opening
    bm_add_beveled_box(bm_pcb, (rj_x, rj_y, pcb_t * 0.5 + 0.049), (0.052, 0.042, 0.008), bevel=0.001, mat_idx=2)
    # 8 Gold Ethernet spring-contact pins inside cavity
    for pi in range(8):
        px = rj_x - 0.019 + pi * (0.038 / 7.0)
        bm_add_beveled_box(bm_pcb, (px, rj_y - 0.010, pcb_t * 0.5 + 0.051), (0.0022, 0.014, 0.003), mat_idx=1)
    # RJ45 Link/Activity LEDs (green + amber)
    bm_add_beveled_box(bm_pcb, (rj_x - 0.022, rj_y + 0.023, pcb_t * 0.5 + 0.051), (0.011, 0.008, 0.004), bevel=0.001, mat_idx=9)
    bm_add_beveled_box(bm_pcb, (rj_x + 0.022, rj_y + 0.023, pcb_t * 0.5 + 0.051), (0.011, 0.008, 0.004), bevel=0.001, mat_idx=10)

    # Quartz Crystal Oscillator (HC-49S metallic oval can) next to MCU
    qx, qy = 0.055, -0.018
    bm_add_rounded_plate(bm_pcb, (qx, qy, pcb_t * 0.5 + 0.003), 0.022, 0.044, 0.005, corner_r=0.009, chamfer=0.001, corner_segs=5, mat_idx=3)
    bm_add_rounded_plate(bm_pcb, (qx, qy, pcb_t * 0.5 + 0.012), 0.017, 0.037, 0.015, corner_r=0.007, chamfer=0.002, corner_segs=5, mat_idx=3)

    # Row of 16 SMD resistors/capacitors & 8 bright onboard SMD status LEDs
    for si in range(10):
        sx = -0.18 + si * 0.032
        sy = -0.122
        bm_add_beveled_box(bm_pcb, (sx, sy, pcb_t * 0.5 + 0.003), (0.016, 0.008, 0.005), bevel=0.0008, mat_idx=2)
        bm_add_beveled_box(bm_pcb, (sx - 0.007, sy, pcb_t * 0.5 + 0.003), (0.004, 0.0085, 0.0055), mat_idx=3)
        bm_add_beveled_box(bm_pcb, (sx + 0.007, sy, pcb_t * 0.5 + 0.003), (0.004, 0.0085, 0.0055), mat_idx=3)
    # 8 Onboard SMD LEDs along upper strip (matching CM9_Lightguide pillars!)
    for li in range(8):
        lx = -0.155 + li * (0.310 / 7.0)
        ly = 0.122
        lmat = 9 if li == 0 else (10 if li == 7 else 11)
        bm_add_beveled_box(bm_pcb, (lx, ly, pcb_t * 0.5 + 0.004), (0.011, 0.008, 0.006), bevel=0.001, mat_idx=lmat)

    # Top & Bottom rows of bright emerald-green Phoenix-style pluggable terminal blocks with brass screws!
    for sign in (1.0, -1.0):
        ty = sign * 0.168
        bm_add_beveled_box(bm_pcb, (0.0, ty, pcb_t * 0.5 + 0.022), (pcb_w - 0.040, 0.044, 0.042), bevel=0.004, segments=2, mat_idx=6)
        for ti in range(8):
            tx = -0.175 + ti * (0.350 / 7.0)
            bm_add_phillips_screw(bm_pcb, (tx, ty, pcb_t * 0.5 + 0.043), radius=0.0085, depth=0.006, mat_idx=7)

    finalize_mesh(
        "CM9_Pcb_Mesh",
        bm_pcb,
        mat=[
            mat_pcb_fr4, mat_pcb_gold, mat_ic_epoxy, mat_chrome, mat_relay_blue,
            mat_cap_sleeve, mat_term_green, mat_brass_screw, mat_screw_slot,
            mat_led_green, mat_led_amber, mat_led_cyan,
        ],
        parent=cm9_pcb_node,
    )

    # --- Layer 2: CM9_Lightguide (Optical acrylic lightpipe comb + terminal shrouds) ---
    cm9_lg_node = make_empty("CM9_Lightguide", (0.0, 0.0, 0.156), parent=mod_cm9)
    bm_lg = bmesh.new()
    # Translucent horizontal optical carrier bar
    bm_add_beveled_box(bm_lg, (0.0, 0.122, 0.0), (0.335, 0.016, 0.012), bevel=0.003, mat_idx=0)
    # 8 precision prismatic cylindrical optical lightguide pillars
    for li in range(8):
        lx = -0.155 + li * (0.310 / 7.0)
        bm_add_cylinder(bm_lg, (lx, 0.122, 0.024), 0.0065, 0.056, axis='Z', segments=14, bevel=0.002, mat_idx=0)
    # Upper & lower snap-in green terminal protective comb covers
    for sign in (1.0, -1.0):
        bm_add_beveled_box(bm_lg, (0.0, sign * 0.168, 0.002), (cw - 0.072, 0.042, 0.018), bevel=0.003, mat_idx=1)

    finalize_mesh("CM9_Lightguide_Mesh", bm_lg, mat=[mat_lightguide, mat_term_green], parent=cm9_lg_node)

    # --- Layer 3: CM9_Cover (Stepped 45mm DIN front cover + Face_CM9) ---
    cm9_cov_node = make_empty("CM9_Cover", (0.0, 0.0, 0.188), parent=mod_cm9)
    bm_cov = bmesh.new()
    # Outer stepped shoulder wings (left/right & top/bottom snap skirts)
    bm_add_rounded_plate(
        bm_cov,
        (0.0, 0.0, 0.0),
        cw - 0.010,
        NOSE_H,
        0.078,
        corner_r=0.014,
        chamfer=0.007,
        corner_segs=6,
        mat_idx=0,
    )
    # Upper & lower sloped terminal guard hoods
    for sign in (1.0, -1.0):
        bm_add_beveled_box(bm_cov, (0.0, sign * (NOSE_H * 0.5 + 0.016), -0.024), (cw - 0.016, 0.036, 0.034), bevel=0.004, mat_idx=1)
        for s in range(7):
            lx = -cw * 0.38 + s * (cw * 0.76 / 6.0)
            bm_add_beveled_box(bm_cov, (lx, sign * (NOSE_H * 0.5 + 0.016), -0.006), (0.042, 0.009, 0.005), bevel=0.001, mat_idx=3)
    # Brushed metallic accent bezel bar along top of CM9 nose
    bm_add_beveled_box(bm_cov, (0.0, NOSE_H * 0.5 - 0.012, 0.040), (cw - 0.042, 0.007, 0.004), bevel=0.001, mat_idx=2)
    # 8 recessed optical LED ports on front cover
    for li in range(8):
        lx = -0.155 + li * (0.310 / 7.0)
        bm_add_cylinder(bm_cov, (lx, NOSE_H * 0.5 - 0.026, 0.040), 0.006, 0.004, axis='Z', segments=12, mat_idx=4)

    finalize_mesh("CM9_Cover_Mesh", bm_cov, mat=[mat_mod_nose, mat_mod_body, mat_chrome, mat_screw_slot, mat_lightguide], parent=cm9_cov_node)

    # Clean [0..1] UV Face_CM9 seated flush on CM9_Cover
    create_uv_screen_plane(
        "Face_CM9",
        center_gltf=(0.0, -0.008, 0.0415),
        w=cw - 0.028,
        h=NOSE_H - 0.048,
        mat=mat_face_base,
        parent=cm9_cov_node,
        threejs_canvas_uv=True,
    )

    # -------------------------------------------------------------------------
    # 8. Smooth 3D Curved Wire Harnesses (Wire_Harnesses) entering comb slots!
    # -------------------------------------------------------------------------
    wires_by_mat = {}
    for m in all_mods:
        w = m["w"]
        n_w = max(3, m["units"] + 1)
        top_duct_y = DUCT_YS[0] if m["y"] > 0 else DUCT_YS[1]
        bot_duct_y = DUCT_YS[1] if m["y"] > 0 else DUCT_YS[2]
        wm = m["wire_mat"]
        wires_by_mat.setdefault(wm, [])

        for wi in range(n_w):
            wx = m["x"] - w * 0.34 + (wi / max(1, n_w - 1)) * (w * 0.68)
            z_term = RAIL_SEAT_Z + 0.118
            z_duct = DUCT_Z0 + 0.068
            # Upper wire: terminal -> smooth vertical -> bend into upper cable duct comb
            wires_by_mat[wm].append([
                (wx, m["y"] + 0.215, z_term),
                (wx, m["y"] + 0.285, z_term - 0.015),
                (wx, top_duct_y - 0.052, z_duct + 0.018),
                (wx, top_duct_y - 0.012, z_duct),
            ])
            # Lower wire: terminal -> smooth vertical -> bend into lower cable duct comb
            alt_mat = mat_wire_blue if wi % 2 == 1 else wm
            wires_by_mat.setdefault(alt_mat, [])
            wires_by_mat[alt_mat].append([
                (wx, m["y"] - 0.215, z_term),
                (wx, m["y"] - 0.285, z_term - 0.015),
                (wx, bot_duct_y + 0.052, z_duct + 0.018),
                (wx, bot_duct_y + 0.012, z_duct),
            ])

    wire_group = make_empty("Wire_Harnesses", (0.0, 0.0, 0.0))
    for idx, (wm, polylines) in enumerate(wires_by_mat.items()):
        create_tube_from_points(
            f"Wires_{wm.name}",
            polylines,
            radius=0.0052,
            mat=wm,
            parent=wire_group,
            bevel_res=3,
            curve_res=6,
        )

    # -------------------------------------------------------------------------
    # 9. Dedicated CAN_Bus_Spine (crisp 90°-radius industrial routed bus for Three.js GLSL shader)
    # -------------------------------------------------------------------------
    z_bus = DUCT_Z0 + DUCT_D + 0.006
    y_top_bus = TOP_RAIL_Y - 0.275
    y_bot_bus = BOT_RAIL_Y + 0.275
    x_right_riser = 0.695
    can_paths = [
        # Crisp rectilinear trunk with tight industrial bend radii
        [
            (all_mods[0]["x"] - 0.14, y_top_bus, z_bus),
            (all_mods[0]["x"] + 0.10, y_top_bus, z_bus),
            (0.05, y_top_bus, z_bus),
            (x_right_riser - 0.05, y_top_bus, z_bus),
            (x_right_riser, y_top_bus - 0.04, z_bus),
            (x_right_riser, 0.04, z_bus),
            (x_right_riser, -0.04, z_bus),
            (x_right_riser, y_bot_bus + 0.04, z_bus),
            (x_right_riser - 0.05, y_bot_bus, z_bus),
            (0.05, y_bot_bus, z_bus),
            (all_mods[4]["x"] + 0.10, y_bot_bus, z_bus),
            (all_mods[4]["x"] - 0.14, y_bot_bus, z_bus),
        ],
    ]
    # Clean vertical CAN bus taps into each module's CAN port
    for m in all_mods:
        y_bus = y_top_bus if m["y"] > 0 else y_bot_bus
        y_port = (m["y"] - 0.215) if m["y"] > 0 else (m["y"] + 0.215)
        can_paths.append([
            (m["x"], y_bus, z_bus),
            (m["x"], (y_bus + y_port) * 0.5, z_bus + 0.004),
            (m["x"], y_port, RAIL_SEAT_Z + 0.118),
        ])

    create_tube_from_points(
        "CAN_Bus_Spine",
        can_paths,
        radius=0.0085,
        mat=mat_can_spine,
        bevel_res=4,
        curve_res=6,
    )

    # -------------------------------------------------------------------------
    # 10. Hinged Cabinet Door (CabinetDoor — PIVOT AT EXACTLY x=-0.84, y=0.0, z=+0.20)
    # -------------------------------------------------------------------------
    door_pivot = make_empty("CabinetDoor", (-0.84, 0.0, 0.20))
    door_w = 1.68
    door_h = 1.99
    stile_w = 0.078
    rail_h = 0.088

    bm_door = bmesh.new()
    # Left, Right, Top, Bottom beveled steel door frame stiles & rails (local x from 0 to +1.68)
    bm_add_beveled_box(bm_door, (stile_w * 0.5, 0.0, 0.014), (stile_w, door_h, 0.028), bevel=0.007, segments=2, mat_idx=0)
    bm_add_beveled_box(bm_door, (door_w - stile_w * 0.5, 0.0, 0.014), (stile_w, door_h, 0.028), bevel=0.007, segments=2, mat_idx=0)
    bm_add_beveled_box(bm_door, (door_w * 0.5, door_h * 0.5 - rail_h * 0.5, 0.014), (door_w - 2 * stile_w + 0.01, rail_h, 0.028), bevel=0.007, segments=2, mat_idx=0)
    bm_add_beveled_box(bm_door, (door_w * 0.5, -door_h * 0.5 + rail_h * 0.5, 0.014), (door_w - 2 * stile_w + 0.01, rail_h, 0.028), bevel=0.007, segments=2, mat_idx=0)

    # Inner dark ceramic frit window trim
    bm_add_beveled_box(bm_door, (door_w * 0.5, 0.0, 0.016), (door_w - 2 * stile_w + 0.012, door_h - 2 * rail_h + 0.012, 0.008), bevel=0.002, mat_idx=2)

    # 3 Matching hinge knuckles on left stile (local x = 0.0)
    for hy in [-0.70, 0.0, 0.70]:
        bm_add_cylinder(bm_door, (0.0, hy + 0.022, 0.0), 0.013, 0.040, axis='Y', segments=14, bevel=0.002, mat_idx=1)

    # Industrial swing-handle cam lock on right stile
    hx = door_w - stile_w * 0.45
    bm_add_rounded_plate(bm_door, (hx, 0.0, 0.032), 0.042, 0.195, 0.016, corner_r=0.012, chamfer=0.003, corner_segs=5, mat_idx=1)
    bm_add_rounded_plate(bm_door, (hx, -0.028, 0.048), 0.024, 0.118, 0.018, corner_r=0.008, chamfer=0.003, corner_segs=4, mat_idx=0)
    bm_add_cylinder(bm_door, (hx, 0.054, 0.042), 0.011, 0.008, axis='Z', segments=14, bevel=0.002, mat_idx=1)

    finalize_mesh("CabinetDoor_Frame", bm_door, mat=[mat_cab_shell, mat_chrome, mat_door_glass], parent=door_pivot)

    # --- Export clean assembled GLB first (door closed at 0 deg, CM9 assembled at rest) ---
    glb_path = os.path.join(PUBLIC_MODELS, "din_cabinet.glb")
    size_mb = export_glb(glb_path)

    # --- Now pose Door OPEN (-100 deg) + CM9 EXPLODED (zero wall clipping, full PCB unobstructed!) for studio preview ---
    door_pivot.rotation_euler = Euler((0.0, 0.0, math.radians(-100.0)), 'XYZ')
    # Safe zero-clipping CM9 exploded pose: PCB glides forward, Lightguide lifts slightly, Cover glides up-right clearly exposing QFP ARM Cortex-M3!
    cm9_pcb_node.location = bvec(0.0, 0.0, 0.235)
    cm9_lg_node.location = bvec(0.0, 0.145, 0.305)
    cm9_cov_node.location = bvec(0.24, 0.255, 0.375)
    cm9_cov_node.rotation_euler = Euler((0.0, 0.0, math.radians(24.0)), 'XYZ')

    setup_studio_render(
        scene,
        cam_pos_gltf=(0.72, 0.24, 3.12),
        target_gltf=(-0.05, 0.02, 0.04),
        lens_mm=42.0,
        hdri_strength=1.25,
        bg_color=(0.13, 0.15, 0.18),
        samples=44,
    )
    # Soft interior cabinet fill light for preview inspection
    ld = bpy.data.lights.new("CabInteriorPreview", type='AREA')
    ld.energy = 18.0
    ld.size = 0.9
    ld.color = (0.92, 0.96, 1.0)
    lo = bpy.data.objects.new("CabInteriorPreview", ld)
    lo.location = bvec(0.0, 0.82, 0.16)
    lo.rotation_euler = (bvec(0.0, -0.1, 0.0) - lo.location).to_track_quat('-Z', 'Y').to_euler()
    link_obj(lo)

    render_preview(os.path.join(ASSETS_SRC, "preview_din.png"))
    return size_mb


# =============================================================================
# MODEL 2: MIMIPANEL SUITE (public/models/mimipanel_suite.glb)
# =============================================================================

def build_mimipanel_suite():
    print("\n=== Building Model 2: mimipanel_suite.glb ===")
    scene = reset_scene()

    # Warm, light architectural plaster microcement wall (NEVER black!)
    mat_wall = make_textured_pbr_mat(
        "Wall_Microcement_Warm",
        diff_path=os.path.join(POLYHAVEN_TEX, "plaster_grey_04", "plaster_grey_04_diff_2k.jpg"),
        rough_path=os.path.join(POLYHAVEN_TEX, "plaster_grey_04", "plaster_grey_04_rough_2k.jpg"),
        nor_path=os.path.join(POLYHAVEN_TEX, "plaster_grey_04", "plaster_grey_04_nor_gl_2k.jpg"),
        uv_scale=(0.85, 0.85),
        tint_hex="#DDD6CC",
        tint_factor=0.38,
        brightness_mult=1.28,
        rough_mult=0.95,
        normal_strength=0.45,
        max_res=1280,
    )

    # Rich oiled American walnut wood for console shelf (tinted from herringbone_parquet texture)
    mat_walnut = make_textured_pbr_mat(
        "Shelf_Walnut_Wood",
        diff_path=os.path.join(POLYHAVEN_TEX, "herringbone_parquet", "herringbone_parquet_diff_2k.jpg"),
        rough_path=os.path.join(POLYHAVEN_TEX, "herringbone_parquet", "herringbone_parquet_rough_2k.jpg"),
        nor_path=os.path.join(POLYHAVEN_TEX, "herringbone_parquet", "herringbone_parquet_nor_gl_2k.jpg"),
        uv_scale=(1.4, 1.4),
        tint_hex="#472B19",
        tint_factor=0.68,
        brightness_mult=0.58,
        rough_mult=0.68,
        normal_strength=0.38,
        coat=0.28,
        max_res=1024,
    )

    mat_brass = make_pbr_mat("Trim_Brushed_Brass", "#D2A95E", metallic=0.94, roughness=0.24)
    mat_shadow_gap = make_pbr_mat("Wall_Shadow_Gap", "#484540", metallic=0.1, roughness=0.75)

    # MiMiPanel CNC Anodized Champagne Aluminum
    mat_champagne = make_pbr_mat("MiMiPanel_Champagne_Alu", "#D6CCC0", metallic=0.90, roughness=0.22, coat=0.15)
    mat_panel_glass_bezel = make_pbr_mat("MiMiPanel_Glass_Bezel", "#0F141C", metallic=0.05, roughness=0.06, coat=0.85)
    mat_panel_screen = make_pbr_mat("MiMiPanel_Screen_Mat", "#141D2B", metallic=0.02, roughness=0.08, coat=0.5, emission_hex="#233754", emission_strength=0.65)
    mat_panel_halo = make_pbr_mat("MiMiPanel_Halo_Mat", "#F5B864", metallic=0.0, roughness=0.25, emission_hex="#F5A642", emission_strength=2.4)

    # Designer 4-gang bronze switch
    mat_sw_bronze = make_pbr_mat("Switch_Dark_Bronze", "#463D36", metallic=0.88, roughness=0.26, coat=0.12)
    mat_sw_key = make_pbr_mat("Switch_Key_Bronze", "#584D44", metallic=0.86, roughness=0.22, coat=0.18)
    mat_sw_led_on = make_pbr_mat("Switch_Led_Warm", "#F8C36B", metallic=0.0, roughness=0.15, emission_hex="#F8B852", emission_strength=3.6)
    mat_sw_led_dim = make_pbr_mat("Switch_Led_Standby", "#7B8798", metallic=0.0, roughness=0.20, emission_hex="#8EA0B8", emission_strength=0.9)

    # Smartphone Titanium + Dock
    mat_titanium = make_pbr_mat("Phone_Natural_Titanium", "#C4BDB4", metallic=0.92, roughness=0.22, coat=0.15)
    mat_phone_back = make_pbr_mat("Phone_Frosted_Glass", "#3C4048", metallic=0.12, roughness=0.28, coat=0.45)
    mat_phone_lens = make_pbr_mat("Phone_Camera_Lens", "#0A0E18", metallic=0.2, roughness=0.04, coat=1.0)
    mat_phone_screen = make_pbr_mat("Phone_Screen_Mat", "#131C2B", metallic=0.02, roughness=0.06, coat=0.6, emission_hex="#1F3452", emission_strength=0.65)
    mat_leather_pad = make_pbr_mat("Dock_Leather_Pad", "#2C2825", metallic=0.0, roughness=0.62)

    # -------------------------------------------------------------------------
    # 1. Warm Light Microcement Architectural Feature Wall (front plane at z=0.0)
    # -------------------------------------------------------------------------
    WALL_W, WALL_H, WALL_D = 1.92, 1.32, 0.080
    bm_wall = bmesh.new()
    # Three architectural wall panels separated by crisp 8 mm recessed vertical shadow-gap reveals!
    # Left bay: x in [-0.96, -0.40], Center bay: [-0.39, +0.39], Right bay: [+0.40, +0.96]
    bm_add_beveled_box(bm_wall, (-0.680, 0.0, -WALL_D / 2), (0.556, WALL_H, WALL_D), bevel=0.004, segments=2, mat_idx=0)
    bm_add_beveled_box(bm_wall, (0.000, 0.0, -WALL_D / 2), (0.776, WALL_H, WALL_D), bevel=0.004, segments=2, mat_idx=0)
    bm_add_beveled_box(bm_wall, (0.680, 0.0, -WALL_D / 2), (0.556, WALL_H, WALL_D), bevel=0.004, segments=2, mat_idx=0)
    # Recessed dark backing behind the vertical shadow-gap reveals
    for rx in [-0.395, 0.395]:
        bm_add_beveled_box(bm_wall, (rx, 0.0, -WALL_D / 2 - 0.003), (0.020, WALL_H - 0.004, WALL_D - 0.008), bevel=0.001, mat_idx=1)
        # Elegant inlaid brushed-brass vertical architectural reveal strip
        bm_add_beveled_box(bm_wall, (rx, 0.0, -0.003), (0.005, WALL_H - 0.06, 0.008), bevel=0.001, mat_idx=2)

    # Horizontal subtle top & bottom brass architectural trim reveals
    bm_add_beveled_box(bm_wall, (0.0, WALL_H / 2 - 0.055, 0.001), (WALL_W - 0.02, 0.007, 0.007), bevel=0.0015, mat_idx=2)
    bm_add_beveled_box(bm_wall, (0.0, -WALL_H / 2 + 0.035, 0.001), (WALL_W - 0.02, 0.007, 0.007), bevel=0.0015, mat_idx=2)

    add_box_uvs(bm_wall, scale=0.75)
    finalize_mesh("Feature_Wall", bm_wall, mat=[mat_wall, mat_shadow_gap, mat_brass])

    # -------------------------------------------------------------------------
    # 2. MiMiPanel (Centered at (0, +0.02, 0.0))
    # -------------------------------------------------------------------------
    PANEL_Y = 0.02
    PW, PH, PD = 0.596, 0.402, 0.022  # CNC body
    SCR_W, SCR_H = 0.544, 0.354       # Exact 1.53:1 display matching textures.ts

    panel_group = make_empty("MiMiPanel_Group", (0.0, PANEL_Y, 0.0))

    # Rear recessed mounting neck + CNC-milled champagne aluminum bezel frame
    bm_pf = bmesh.new()
    # Wall mounting shadow-standoff neck (creates crisp 8 mm architectural float!)
    bm_add_rounded_plate(bm_pf, (0.0, 0.0, 0.0045), PW - 0.044, PH - 0.044, 0.009, corner_r=0.016, chamfer=0.002, corner_segs=6, mat_idx=1)
    # Main CNC chamfered champagne aluminum outer unibody frame with recessed window
    bm_add_rounded_hollow_frame(
        bm_pf,
        center_gltf=(0.0, 0.0, 0.019),
        outer_w=PW,
        outer_h=PH,
        inner_w=SCR_W + 0.024,
        inner_h=SCR_H + 0.024,
        depth=PD,
        outer_r=0.020,   # proportional r = 12mm architectural corner radius
        inner_r=0.010,
        chamfer=0.0045,  # bright diamond-cut 45° CNC catch-light bevel!
        corner_segs=8,
        mat_idx=0,
    )
    # Recessed 2.5D black glass bezel backing plate behind screen
    bm_add_rounded_plate(
        bm_pf,
        (0.0, 0.0, 0.022),
        SCR_W + 0.026,
        SCR_H + 0.026,
        0.012,
        corner_r=0.010,
        chamfer=0.0025,
        corner_segs=6,
        mat_idx=1,
    )
    finalize_mesh("MiMiPanel_Frame", bm_pf, mat=[mat_champagne, mat_panel_glass_bezel], parent=panel_group)

    # Hidden rear ambient backlight contour diffuser (MiMiPanel_Halo)
    bm_halo = bmesh.new()
    bm_add_rounded_hollow_frame(
        bm_halo,
        center_gltf=(0.0, 0.0, 0.0045),
        outer_w=PW + 0.008,
        outer_h=PH + 0.008,
        inner_w=PW - 0.044,
        inner_h=PH - 0.044,
        depth=0.006,
        outer_r=0.022,
        inner_r=0.015,
        chamfer=0.001,
        corner_segs=6,
        mat_idx=0,
    )
    finalize_mesh("MiMiPanel_Halo", bm_halo, mat=mat_panel_halo, parent=panel_group)

    # Flat rectangular clickable screen with clean [0..1] UV (MiMiPanel_Screen)
    create_uv_screen_plane(
        "MiMiPanel_Screen",
        center_gltf=(0.0, 0.0, 0.0292),
        w=SCR_W,
        h=SCR_H,
        mat=mat_panel_screen,
        parent=panel_group,
        threejs_canvas_uv=True,
    )

    # -------------------------------------------------------------------------
    # 3. Designer 4-Gang Metallic Wall Switch (Left of MiMiPanel, flush at x=-0.59)
    # -------------------------------------------------------------------------
    sw_group = make_empty("WallSwitch_Group", (-0.59, PANEL_Y, 0.0))
    SW_SIZE = 0.172
    bm_swf = bmesh.new()
    # Ultra-slim CNC bronze surround frame flush with plaster wall
    bm_add_rounded_hollow_frame(
        bm_swf,
        center_gltf=(0.0, 0.0, 0.006),
        outer_w=SW_SIZE,
        outer_h=SW_SIZE,
        inner_w=SW_SIZE - 0.016,
        inner_h=SW_SIZE - 0.016,
        depth=0.012,
        outer_r=0.008,
        inner_r=0.004,
        chamfer=0.0025,
        corner_segs=6,
        mat_idx=0,
    )
    # Recessed inner dark shadow backplate behind the 1.5 mm key micro-gaps
    bm_add_beveled_box(bm_swf, (0.0, 0.0, 0.004), (SW_SIZE - 0.014, SW_SIZE - 0.014, 0.006), bevel=0.001, mat_idx=1)
    finalize_mesh("Switch_Frame", bm_swf, mat=[mat_sw_bronze, mat_shadow_gap], parent=sw_group)

    # 4 Individual Tactile Rounded Metal Keys (2x2 grid with crisp 2 mm micro-gap) + Switch_Led_0..3
    key_gap = 0.003
    key_w = (SW_SIZE - 0.022 - key_gap) * 0.5
    key_positions = [
        (-key_w * 0.5 - key_gap * 0.5, +key_w * 0.5 + key_gap * 0.5),  # 0: top-left (Morning)
        (+key_w * 0.5 + key_gap * 0.5, +key_w * 0.5 + key_gap * 0.5),  # 1: top-right (Evening)
        (-key_w * 0.5 - key_gap * 0.5, -key_w * 0.5 - key_gap * 0.5),  # 2: bot-left (Cinema)
        (+key_w * 0.5 + key_gap * 0.5, -key_w * 0.5 - key_gap * 0.5),  # 3: bot-right (Night)
    ]
    for idx, (kx, ky) in enumerate(key_positions):
        bm_k = bmesh.new()
        bm_add_rounded_plate(
            bm_k,
            (0.0, 0.0, 0.0),
            key_w,
            key_w,
            0.011,
            corner_r=0.004,
            chamfer=0.002,
            corner_segs=4,
            mat_idx=0,
        )
        finalize_mesh(f"Switch_Key_{idx}", bm_k, mat=mat_sw_key, loc_gltf=(kx, ky, 0.011), parent=sw_group)

        # Ultra-thin horizontal LED lightguide indicator slit on each key
        bm_l = bmesh.new()
        bm_add_beveled_box(bm_l, (0.0, 0.0, 0.0), (key_w * 0.48, 0.0036, 0.003), bevel=0.0008, mat_idx=0)
        led_mat = mat_sw_led_on if idx == 1 else mat_sw_led_dim
        finalize_mesh(f"Switch_Led_{idx}", bm_l, mat=led_mat, loc_gltf=(kx, ky - key_w * 0.28, 0.0168), parent=sw_group)

    # -------------------------------------------------------------------------
    # 4. Smartphone on Minimalist Wall-Mounted Walnut + Aluminum Console Dock
    #    (Right of MiMiPanel at x=+0.60 — ZERO levitation!)
    # -------------------------------------------------------------------------
    DOCK_X = 0.60
    SHELF_Y = -0.175
    dock_group = make_empty("Phone_Dock_Group", (DOCK_X, SHELF_Y, 0.0))

    bm_shelf = bmesh.new()
    # Wall-mounted brushed champagne aluminum structural bracket cleat (rigidly flush with z=0.0!)
    bm_add_beveled_box(bm_shelf, (0.0, -0.016, 0.008), (0.270, 0.044, 0.016), bevel=0.003, mat_idx=1)
    # Sculpted oiled walnut floating console shelf projecting from z=0.0 to z=+0.175
    bm_add_beveled_box(bm_shelf, (0.0, 0.0, 0.088), (0.296, 0.026, 0.176), bevel=0.004, segments=2, mat_idx=0)
    # Brushed brass trim inlay along front edge of shelf
    bm_add_beveled_box(bm_shelf, (0.0, 0.0, 0.176), (0.290, 0.006, 0.004), bevel=0.001, mat_idx=2)
    add_box_uvs(bm_shelf, scale=2.2)

    # Angled aluminum charging dock cradle sitting solidly ON TOP of the shelf (y = +0.013)
    bm_add_beveled_box(bm_shelf, (0.0, 0.018, 0.086), (0.140, 0.012, 0.095), bevel=0.004, segments=2, mat_idx=1)
    # Front soft-touch leather lip ledge that holds phone bottom edge
    bm_add_beveled_box(bm_shelf, (0.0, 0.028, 0.122), (0.128, 0.014, 0.014), bevel=0.003, mat_idx=3)
    # Angled brushed aluminum rear support backrest rising from dock plinth
    backrest_pts = [
        (-0.048, 0.022, 0.068),
        (0.048, 0.022, 0.068),
        (0.042, 0.145, 0.036),
        (-0.042, 0.145, 0.036),
    ]
    # Build angled backrest slab via clean beveled box rotated in a helper bmesh
    bm_br = bmesh.new()
    bm_add_beveled_box(bm_br, (0.0, 0.0, 0.0), (0.092, 0.132, 0.012), bevel=0.003, segments=2, mat_idx=1)
    # Tilt back 14 deg around X (in glTF: top tilts toward -Z; in Blender: around +X by +14 deg -> check!)
    # Verify: glTF (0, y, z) -> Blender (0, -z, y). Rotate Blender +X by +a: y' = y*cos - z*sin => -z' = -z*cos - y*sin => z' = z*cos + y*sin (tilts top toward +Z).
    # So to tilt top toward -Z (leaning back against wall), rotate Blender +X by -14 deg!
    bmesh.ops.rotate(bm_br, verts=bm_br.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-14.0), 3, 'X'))
    bmesh.ops.translate(bm_br, verts=bm_br.verts, vec=bvec(0.0, 0.084, 0.068))
    # Copy bm_br into bm_shelf
    me_tmp = bpy.data.meshes.new("_tmp_br")
    bm_br.to_mesh(me_tmp)
    bm_br.free()
    bm_shelf.from_mesh(me_tmp)
    bpy.data.meshes.remove(me_tmp)

    finalize_mesh("Phone_Shelf", bm_shelf, mat=[mat_walnut, mat_champagne, mat_brass, mat_leather_pad], parent=dock_group)

    # Smartphone resting FIRMLY on dock ledge (bottom sits at y=+0.024, z=+0.111, leaning back 14 deg!)
    PW_P, PH_P, PD_P = 0.132, 0.272, 0.011
    tilt_rad = math.radians(-14.0)  # leans top backward toward -Z
    # Place Phone_Group pivot at phone center so screen and chassis align cleanly:
    # Bottom of phone is at local y = -PH_P/2. When tilted back by 14 deg around X:
    # bottom_y_offset = -PH_P/2 * cos(14°), bottom_z_offset = +PH_P/2 * sin(14°)
    phone_cy = 0.026 + (PH_P * 0.5) * math.cos(math.radians(14.0))
    phone_cz = 0.112 - (PH_P * 0.5) * math.sin(math.radians(14.0))
    phone_group = make_empty("Phone_Group", (0.0, phone_cy, phone_cz), parent=dock_group)
    # Tilt back 14 deg around X and angle slightly (-8 deg around Y/Blender-Z) toward center viewer
    phone_group.rotation_euler = Euler((tilt_rad, 0.0, math.radians(-8.0)), 'XYZ')

    bm_ph = bmesh.new()
    # Sculpted rounded natural titanium frame with micro-chamfers
    bm_add_rounded_plate(bm_ph, (0.0, 0.0, 0.0), PW_P, PH_P, PD_P, corner_r=0.019, chamfer=0.0022, corner_segs=8, mat_idx=0)
    # Frosted dark rear glass insert
    bm_add_rounded_plate(bm_ph, (0.0, 0.0, -PD_P * 0.5 - 0.0002), PW_P - 0.008, PH_P - 0.008, 0.002, corner_r=0.016, chamfer=0.0005, corner_segs=6, mat_idx=1)
    # Front dark OLED bezel frame
    bm_add_rounded_plate(bm_ph, (0.0, 0.0, PD_P * 0.5 - 0.0005), PW_P - 0.006, PH_P - 0.006, 0.002, corner_r=0.017, chamfer=0.0006, corner_segs=6, mat_idx=2)
    # Side tactile buttons (Volume Up/Down + Action left, Power right)
    bm_add_beveled_box(bm_ph, (-PW_P * 0.5 - 0.0012, 0.056, 0.0), (0.003, 0.012, 0.0035), bevel=0.0006, mat_idx=0)
    bm_add_beveled_box(bm_ph, (-PW_P * 0.5 - 0.0012, 0.028, 0.0), (0.003, 0.022, 0.0035), bevel=0.0006, mat_idx=0)
    bm_add_beveled_box(bm_ph, (-PW_P * 0.5 - 0.0012, -0.002, 0.0), (0.003, 0.022, 0.0035), bevel=0.0006, mat_idx=0)
    bm_add_beveled_box(bm_ph, (+PW_P * 0.5 + 0.0012, 0.024, 0.0), (0.003, 0.032, 0.0035), bevel=0.0006, mat_idx=0)
    # Rear Triple-Camera Plateau (top-left of rear face)
    cam_x, cam_y = -0.026, 0.088
    bm_add_rounded_plate(bm_ph, (cam_x, cam_y, -PD_P * 0.5 - 0.0028), 0.056, 0.058, 0.005, corner_r=0.012, chamfer=0.0015, corner_segs=5, mat_idx=1)
    for (lx, ly) in [(-0.013, 0.014), (-0.013, -0.014), (0.013, 0.0)]:
        bm_add_cylinder(bm_ph, (cam_x + lx, cam_y + ly, -PD_P * 0.5 - 0.006), 0.0115, 0.004, axis='Z', segments=18, bevel=0.001, mat_idx=0)
        bm_add_cylinder(bm_ph, (cam_x + lx, cam_y + ly, -PD_P * 0.5 - 0.0072), 0.0085, 0.0025, axis='Z', segments=16, mat_idx=2)

    finalize_mesh("Phone_Body", bm_ph, mat=[mat_titanium, mat_phone_back, mat_phone_lens], parent=phone_group)

    # Clean [0..1] UV Phone_Screen seated flush on front face
    create_uv_screen_plane(
        "Phone_Screen",
        center_gltf=(0.0, 0.0, PD_P * 0.5 + 0.0012),
        w=0.118,
        h=0.252,
        mat=mat_phone_screen,
        parent=phone_group,
        threejs_canvas_uv=True,
    )

    # --- Export GLB ---
    glb_path = os.path.join(PUBLIC_MODELS, "mimipanel_suite.glb")
    size_mb = export_glb(glb_path)

    # --- Studio Preview Render (balanced framing showing Switch + MiMiPanel + Walnut Dock & Smartphone!) ---
    setup_studio_render(
        scene,
        cam_pos_gltf=(0.20, 0.14, 2.28),
        target_gltf=(0.01, -0.01, 0.04),
        lens_mm=44.0,
        hdri_strength=1.22,
        bg_color=(0.22, 0.21, 0.20),
        samples=44,
    )
    render_preview(os.path.join(ASSETS_SRC, "preview_panel.png"))
    return size_mb


# =============================================================================
# MODEL 3: WLS4 PODIUM & MOTORIZED BALL VALVE (public/models/wls4_podium.glb)
# =============================================================================

def build_wls4_podium():
    print("\n=== Building Model 3: wls4_podium.glb ===")
    scene = reset_scene()

    # Materials
    mat_plinth = make_pbr_mat("Podium_Brushed_Graphite", "#262E3B", metallic=0.72, roughness=0.32, coat=0.18)
    mat_plinth_deck = make_pbr_mat("Podium_Inner_Slate", "#1C232E", metallic=0.35, roughness=0.42)
    mat_brass_ring = make_pbr_mat("Podium_Brass_Rim", "#D6A856", metallic=0.95, roughness=0.20)

    # Realistic PolyHaven 2K->1.2K PBR slate porcelain floor tile!
    mat_tile = make_textured_pbr_mat(
        "Porcelain_Slate_Tile",
        diff_path=os.path.join(POLYHAVEN_TEX, "slate_floor", "slate_floor_diff_2k.jpg"),
        rough_path=os.path.join(POLYHAVEN_TEX, "slate_floor", "slate_floor_rough_2k.jpg"),
        nor_path=os.path.join(POLYHAVEN_TEX, "slate_floor", "slate_floor_nor_gl_2k.jpg"),
        uv_scale=(1.2, 1.2),
        brightness_mult=1.25,
        rough_mult=0.78,
        normal_strength=0.55,
        coat=0.18,
        max_res=1280,
    )
    mat_tile_bisque = make_pbr_mat("Porcelain_Cut_Bisque", "#3D3A38", metallic=0.0, roughness=0.74)
    mat_mortar = make_pbr_mat("Tile_Screed_Substrate", "#6E737A", metallic=0.0, roughness=0.86)
    mat_membrane = make_pbr_mat("Tile_Waterproof_Membrane", "#283340", metallic=0.0, roughness=0.65)

    # WLS4 sensor materials
    mat_steel = make_pbr_mat("WLS4_Polished_316L", "#D8E0EA", metallic=0.96, roughness=0.14)
    mat_steel_satin = make_pbr_mat("WLS4_Satin_Steel", "#9AA6B5", metallic=0.90, roughness=0.28)
    mat_epdm = make_pbr_mat("Rubber_EPDM_Seal", "#191C22", metallic=0.0, roughness=0.72)
    mat_gold = make_pbr_mat("WLS4_Gold_Electrodes", "#ECC262", metallic=0.98, roughness=0.12)
    mat_lens_dome = make_pbr_mat("WLS4_Optical_Dome", "#E6F7FF", metallic=0.0, roughness=0.06, coat=0.9, alpha=0.42)
    mat_wls_led = make_pbr_mat("WLS4_Led_Mat", "#10B981", metallic=0.0, roughness=0.15, emission_hex="#10B981", emission_strength=4.0)

    # Brass plumbing manifold & steel pipe clamp stands
    mat_brass_cast = make_pbr_mat("Valve_Cast_Brass", "#CCA04A", metallic=0.90, roughness=0.26)
    mat_brass_machined = make_pbr_mat("Valve_Machined_Brass", "#DFB55E", metallic=0.94, roughness=0.18)
    mat_pipe_bore = make_pbr_mat("Pipe_Inner_Dark", "#12151A", metallic=0.4, roughness=0.85)
    mat_clamp_steel = make_pbr_mat("Clamp_Galvanized_Steel", "#AEB8C4", metallic=0.88, roughness=0.28)
    mat_actuator = make_pbr_mat("Actuator_DieCast_Dark", "#252E3C", metallic=0.45, roughness=0.36, coat=0.15)
    mat_act_led = make_pbr_mat("Actuator_Led_Mat", "#10B981", metallic=0.0, roughness=0.15, emission_hex="#10B981", emission_strength=3.2)
    mat_handle_red = make_pbr_mat("Valve_Handle_Crimson", "#D93636", metallic=0.30, roughness=0.26, coat=0.35)
    mat_flow = make_pbr_mat("Water_Flow_Cyan", "#38BDF8", metallic=0.0, roughness=0.15, alpha=0.52, emission_hex="#38BDF8", emission_strength=2.2)

    DECK_Y = 0.045  # Top deck of circular podium

    # -------------------------------------------------------------------------
    # 1. Circular Architectural Inspection Podium + Satin Brass Rim
    # -------------------------------------------------------------------------
    bm_pod = bmesh.new()
    # Lathe-turned multi-tier graphite drum (y from -0.050 to +0.045)
    pod_profile = [
        (0.0, -0.050),
        (0.905, -0.050),
        (0.918, -0.038),
        (0.910, -0.008),
        (0.892, -0.002),  # waist shadow reveal groove
        (0.892, 0.008),
        (0.902, 0.014),
        (0.890, 0.036),
        (0.878, DECK_Y),
        (0.848, DECK_Y),
        (0.842, DECK_Y - 0.004),
        (0.0, DECK_Y - 0.004),
    ]
    bm_add_lathe(bm_pod, pod_profile, (0.0, 0.0, 0.0), axis='Y', segments=64, mat_idx=0)
    # Recessed inner slate deck surface right at DECK_Y
    bm_add_cylinder(bm_pod, (0.0, DECK_Y - 0.002, 0.0), 0.844, 0.004, axis='Y', segments=64, mat_idx=1)
    finalize_mesh("Podium_Base", bm_pod, mat=[mat_plinth, mat_plinth_deck])

    # Thin satin-brass architectural rim collar inlaid around top perimeter
    bm_ring = bmesh.new()
    ring_profile = [
        (0.848, DECK_Y - 0.001),
        (0.878, DECK_Y - 0.001),
        (0.884, DECK_Y + 0.005),
        (0.876, DECK_Y + 0.008),
        (0.854, DECK_Y + 0.008),
        (0.848, DECK_Y + 0.004),
        (0.848, DECK_Y - 0.001),
    ]
    bm_add_lathe(bm_ring, ring_profile, (0.0, 0.0, 0.0), axis='Y', segments=64, mat_idx=0)
    finalize_mesh("Podium_BrassRing", bm_ring, mat=mat_brass_ring)

    # -------------------------------------------------------------------------
    # 2. Left Side: Porcelain Tile Cutaway Slab + True Flush-Mounted WLS4 (8x Macro)
    # -------------------------------------------------------------------------
    WLS_X, WLS_Z = -0.32, 0.04
    TILE_TOP_Y = DECK_Y + 0.082  # +0.127

    bm_tile = bmesh.new()
    # Bottom beveled screed/mortar substrate sitting rigidly on DECK_Y (+0.045 -> +0.087)
    bm_add_beveled_box(bm_tile, (WLS_X, DECK_Y + 0.021, WLS_Z), (0.68, 0.042, 0.68), bevel=0.007, segments=2, mat_idx=1)
    # Waterproofing membrane layer (+0.087 -> +0.093)
    bm_add_beveled_box(bm_tile, (WLS_X, DECK_Y + 0.045, WLS_Z), (0.665, 0.006, 0.665), bevel=0.001, mat_idx=2)

    # Top square porcelain slate tile (exact 90° corners!) with REAL circular counterbore for flush WLS4!
    # 32 segments -> indices 4, 12, 20, 28 land EXACTLY on 45°, 135°, 225°, 315° square corners!
    segs = 32
    r_hole = 0.149
    hw = 0.325
    hd = 0.325
    y0 = DECK_Y + 0.048
    y1 = TILE_TOP_Y
    bevel_t = 0.004

    def square_perimeter_pt(ang, rx, rz):
        ca, sa = math.cos(ang), math.sin(ang)
        scale = min(rx / max(1e-6, abs(ca)), rz / max(1e-6, abs(sa)))
        return ca * scale, sa * scale

    outer_bot, outer_top, outer_bev = [], [], []
    inner_bot, inner_top = [], []
    for s in range(segs):
        ang = 2.0 * math.pi * s / segs
        ox, oz = square_perimeter_pt(ang, hw, hd)
        bx, bz = square_perimeter_pt(ang, hw - bevel_t, hd - bevel_t)
        ix, iz = r_hole * math.cos(ang), r_hole * math.sin(ang)
        outer_bot.append(bm_tile.verts.new(bvec(WLS_X + ox, y0, WLS_Z + oz)))
        outer_top.append(bm_tile.verts.new(bvec(WLS_X + ox, y1 - bevel_t, WLS_Z + oz)))
        outer_bev.append(bm_tile.verts.new(bvec(WLS_X + bx, y1, WLS_Z + bz)))
        inner_bot.append(bm_tile.verts.new(bvec(WLS_X + ix, y0, WLS_Z + iz)))
        inner_top.append(bm_tile.verts.new(bvec(WLS_X + ix, y1, WLS_Z + iz)))

    for s in range(segs):
        sn = (s + 1) % segs
        # Outer cut bisque vertical wall (clean matte stoneware body — zero UV stretching!)
        f1 = bm_tile.faces.new((outer_bot[s], outer_bot[sn], outer_top[sn], outer_top[s]))
        f1.material_index = 3
        # Outer top chamfer
        f2 = bm_tile.faces.new((outer_top[s], outer_top[sn], outer_bev[sn], outer_bev[s]))
        f2.material_index = 0
        # Top glazed porcelain slate surface (from outer_bev to inner_top hole rim)
        f3 = bm_tile.faces.new((outer_bev[s], outer_bev[sn], inner_top[sn], inner_top[s]))
        f3.material_index = 0
        # Inner bore wall
        f4 = bm_tile.faces.new((inner_top[s], inner_top[sn], inner_bot[sn], inner_bot[s]))
        f4.material_index = 3

    add_box_uvs(bm_tile, scale=1.4)
    finalize_mesh("Tile_Cutaway", bm_tile, mat=[mat_tile, mat_mortar, mat_membrane, mat_tile_bisque])

    # --- High-Detail Macro WLS4 Sensor seated TRUE FLUSH inside the bore ---
    wls_group = make_empty("WLS4_Sensor", (WLS_X, TILE_TOP_Y, WLS_Z))

    bm_wls = bmesh.new()
    # 1. Black EPDM silicone O-ring sealing gasket right at tile bore rim
    oring_prof = [
        (0.143, -0.005),
        (0.151, -0.003),
        (0.153, 0.001),
        (0.150, 0.004),
        (0.143, 0.003),
        (0.143, -0.005),
    ]
    bm_add_lathe(bm_wls, oring_prof, (0.0, 0.0, 0.0), axis='Y', segments=48, mat_idx=2)

    # 2. Precision lathe-turned 316L polished stainless steel outer bezel ring (flush + 5 mm chamfered crown)
    bezel_prof = [
        (0.108, -0.026),
        (0.145, -0.026),
        (0.145, 0.002),
        (0.141, 0.007),  # crisp machined outer chamfer
        (0.120, 0.008),  # brushed flat crown
        (0.114, 0.005),  # inner beveled lip
        (0.112, -0.002),
        (0.0, -0.002),
    ]
    bm_add_lathe(bm_wls, bezel_prof, (0.0, 0.0, 0.0), axis='Y', segments=48, mat_idx=0)

    # 3. Satin-brushed inner sensor face disc + subtle concentric machined groove
    face_prof = [
        (0.0, 0.001),
        (0.048, 0.001),
        (0.052, 0.0035),
        (0.111, 0.0035),
        (0.112, -0.002),
        (0.0, -0.002),
    ]
    bm_add_lathe(bm_wls, face_prof, (0.0, 0.0, 0.0), axis='Y', segments=48, mat_idx=1)

    # 4. Two lathe-turned gold-plated sensing electrodes with spherical domes & insulated PEEK collars
    for dx in (-0.066, +0.066):
        # Dark PEEK insulation collar
        bm_add_cylinder(bm_wls, (dx, 0.006, 0.0), 0.024, 0.006, axis='Y', segments=24, bevel=0.0015, mat_idx=2)
        # Turned gold probe with flanged shoulder + hemispherical top dome!
        elec_prof = [(0.018, 0.006), (0.018, 0.014), (0.0155, 0.017), (0.0155, 0.024)]
        # Add smooth hemisphere dome cap
        dome_r = 0.0155
        for step in range(1, 7):
            ang = (math.pi * 0.5) * (step / 6.0)
            elec_prof.append((dome_r * math.cos(ang), 0.024 + dome_r * math.sin(ang)))
        bm_add_lathe(bm_wls, elec_prof, (dx, 0.0, 0.0), axis='Y', segments=24, mat_idx=3)

    finalize_mesh("WLS4_Body", bm_wls, mat=[mat_steel, mat_steel_satin, mat_epdm, mat_gold], parent=wls_group)

    # 5. Central WLS4_Led emitter (separate named node for Three.js alarm color switch)
    bm_wled = bmesh.new()
    led_prof = [(0.022, 0.002)]
    for step in range(1, 7):
        ang = (math.pi * 0.5) * (step / 6.0)
        led_prof.append((0.022 * math.cos(ang), 0.006 + 0.014 * math.sin(ang)))
    bm_add_lathe(bm_wled, led_prof, (0.0, 0.0, 0.0), axis='Y', segments=24, mat_idx=0)
    finalize_mesh("WLS4_Led", bm_wled, mat=mat_wls_led, parent=wls_group)

    # 6. Translucent optical central lens dome over WLS4_Led
    bm_dome = bmesh.new()
    dome_prof = [(0.044, 0.002), (0.044, 0.006)]
    for step in range(1, 9):
        ang = (math.pi * 0.5) * (step / 8.0)
        dome_prof.append((0.044 * math.cos(ang), 0.006 + 0.022 * math.sin(ang)))
    bm_add_lathe(bm_dome, dome_prof, (0.0, 0.0, 0.0), axis='Y', segments=32, mat_idx=0)
    finalize_mesh("WLS4_Dome", bm_dome, mat=mat_lens_dome, parent=wls_group)

    # -------------------------------------------------------------------------
    # 3. Right Side: Brass Plumbing Manifold + Motorized Ball Valve
    #    RIGIDLY MOUNTED ON 2 BOLTED STEEL PIPE CLAMP PEDESTALS (0 LEVITATION!)
    # -------------------------------------------------------------------------
    PIPE_Y = 0.225
    PIPE_Z = -0.020
    VALVE_X = 0.370
    PIPE_R = 0.054

    # --- A. Two Heavy-Duty Steel Pipe Clamp Pedestal Stands (Pipe_Supports) ---
    # Standing solidly on DECK_Y = +0.045 at x = +0.135 (upstream) and x = +0.675 (downstream)
    bm_sup = bmesh.new()
    for sx in (0.135, 0.675):
        # 1. Bolted rectangular steel base flange resting 100% flush on DECK_Y
        bm_add_beveled_box(bm_sup, (sx, DECK_Y + 0.009, PIPE_Z), (0.105, 0.018, 0.145), bevel=0.003, segments=2, mat_idx=0)
        # 4 Hex anchor bolts + washers fixing base plate to podium
        for bx in (-0.036, 0.036):
            for bz in (-0.052, 0.052):
                bm_add_cylinder(bm_sup, (sx + bx, DECK_Y + 0.020, PIPE_Z + bz), 0.011, 0.004, axis='Y', segments=12, mat_idx=0)
                bm_add_hex_nut(bm_sup, (sx + bx, DECK_Y + 0.027, PIPE_Z + bz), 0.009, 0.010, axis='Y', mat_idx=0)

        # 2. Vertical M16 threaded steel support column + top/bottom hex locknuts
        col_h = (PIPE_Y - PIPE_R - 0.010) - (DECK_Y + 0.016)
        col_cy = (DECK_Y + 0.016) + col_h * 0.5
        bm_add_cylinder(bm_sup, (sx, col_cy, PIPE_Z), 0.017, col_h, axis='Y', segments=18, mat_idx=0)
        # Thread ribs along vertical pillar
        for ti in range(5):
            ty = DECK_Y + 0.042 + ti * (col_h * 0.15)
            bm_add_cylinder(bm_sup, (sx, ty, PIPE_Z), 0.019, 0.005, axis='Y', segments=18, mat_idx=0)
        # Bottom & top leveling hex locknuts
        bm_add_hex_nut(bm_sup, (sx, DECK_Y + 0.026, PIPE_Z), 0.028, 0.016, axis='Y', mat_idx=0)
        bm_add_hex_nut(bm_sup, (sx, PIPE_Y - PIPE_R - 0.016, PIPE_Z), 0.026, 0.016, axis='Y', mat_idx=0)

        # 3. Black EPDM acoustic rubber ring lining inside steel pipe clamp
        bm_add_cylinder(bm_sup, (sx, PIPE_Y, PIPE_Z), PIPE_R + 0.006, 0.044, axis='X', segments=28, bevel=0.002, mat_idx=1)

        # 4. Heavy-duty two-piece galvanized steel pipe clamp collar wrapping tightly around rubber ring
        bm_add_cylinder(bm_sup, (sx, PIPE_Y, PIPE_Z), PIPE_R + 0.014, 0.036, axis='X', segments=28, bevel=0.0025, mat_idx=0)

        # 5. Clamping ear flanges front & back + vertical M8 clamping bolts & nuts!
        for z_sign in (-1.0, 1.0):
            ez = PIPE_Z + z_sign * (PIPE_R + 0.026)
            # Upper & lower split ear tabs
            bm_add_beveled_box(bm_sup, (sx, PIPE_Y + 0.009, ez), (0.034, 0.009, 0.032), bevel=0.002, mat_idx=0)
            bm_add_beveled_box(bm_sup, (sx, PIPE_Y - 0.009, ez), (0.034, 0.009, 0.032), bevel=0.002, mat_idx=0)
            # Clamping bolt shaft + hex head top + hex nut bottom
            bm_add_cylinder(bm_sup, (sx, PIPE_Y, ez + z_sign * 0.003), 0.006, 0.042, axis='Y', segments=12, mat_idx=0)
            bm_add_hex_nut(bm_sup, (sx, PIPE_Y + 0.020, ez + z_sign * 0.003), 0.011, 0.010, axis='Y', mat_idx=0)
            bm_add_hex_nut(bm_sup, (sx, PIPE_Y - 0.020, ez + z_sign * 0.003), 0.011, 0.010, axis='Y', mat_idx=0)

    finalize_mesh("Pipe_Supports", bm_sup, mat=[mat_clamp_steel, mat_epdm])

    # --- B. Solid Brass Pipe Manifold + Union Nuts + Threads + Cast Ball-Valve Body ---
    bm_brass = bmesh.new()
    # Upstream supply pipe (x: 0.055 -> 0.255)
    bm_add_cylinder(bm_brass, (0.155, PIPE_Y, PIPE_Z), PIPE_R, 0.200, axis='X', segments=28, bevel=0.003, mat_idx=0)
    # Upstream end beveled flange collar + dark hollow inner bore
    bm_add_cylinder(bm_brass, (0.062, PIPE_Y, PIPE_Z), 0.072, 0.024, axis='X', segments=28, bevel=0.004, mat_idx=1)
    bm_add_cylinder(bm_brass, (0.049, PIPE_Y, PIPE_Z), 0.038, 0.006, axis='X', segments=24, mat_idx=2)

    # Downstream outlet pipe (x: 0.485 -> 0.755)
    bm_add_cylinder(bm_brass, (0.620, PIPE_Y, PIPE_Z), PIPE_R, 0.270, axis='X', segments=28, bevel=0.003, mat_idx=0)
    # Downstream terminal beveled flange collar + dark hollow inner bore
    bm_add_cylinder(bm_brass, (0.748, PIPE_Y, PIPE_Z), 0.072, 0.024, axis='X', segments=28, bevel=0.004, mat_idx=1)
    bm_add_cylinder(bm_brass, (0.761, PIPE_Y, PIPE_Z), 0.038, 0.006, axis='X', segments=24, mat_idx=2)

    # Two Hexagonal Union Nuts («американки») + 3D machined pipe thread rings on left & right of ball valve
    for (nx, th_dir) in [(0.255, -1.0), (0.485, 1.0)]:
        bm_add_hex_nut(bm_brass, (nx, PIPE_Y, PIPE_Z), 0.088, 0.044, axis='X', mat_idx=1)
        # 4 machined thread ridges next to each union nut
        for ti in range(4):
            tx = nx + th_dir * (0.028 + ti * 0.0085)
            bm_add_cylinder(bm_brass, (tx, PIPE_Y, PIPE_Z), PIPE_R + 0.008, 0.0048, axis='X', segments=24, bevel=0.001, mat_idx=1)

    # Cast Brass Ball-Valve Central Chamber (lathe-turned bulbous spherical-barrel valve casting!)
    valve_prof = [
        (0.068, -0.095),
        (0.078, -0.075),
        (0.096, -0.045),
        (0.104, -0.015),
        (0.104, 0.015),
        (0.096, 0.045),
        (0.078, 0.075),
        (0.068, 0.095),
    ]
    bm_add_lathe(bm_brass, valve_prof, (VALVE_X, PIPE_Y, PIPE_Z), axis='X', segments=32, mat_idx=0, close_bottom=True, close_top=True)

    # Vertical cast brass valve bonnet stem + ISO 5211 square actuator mounting pad + 4 stainless bolts
    bm_add_cylinder(bm_brass, (VALVE_X, PIPE_Y + 0.098, PIPE_Z), 0.042, 0.090, axis='Y', segments=24, bevel=0.004, mat_idx=0)
    bm_add_beveled_box(bm_brass, (VALVE_X, PIPE_Y + 0.144, PIPE_Z), (0.115, 0.018, 0.115), bevel=0.004, segments=2, mat_idx=1)
    for bx in (-0.042, 0.042):
        for bz in (-0.042, 0.042):
            bm_add_cylinder(bm_brass, (VALVE_X + bx, PIPE_Y + 0.156, PIPE_Z + bz), 0.008, 0.010, axis='Y', segments=12, bevel=0.0015, mat_idx=3)

    finalize_mesh("Brass_Manifold", bm_brass, mat=[mat_brass_cast, mat_brass_machined, mat_pipe_bore, mat_steel])

    # --- C. Downstream Luminous Water Flow Marker (Water_Flow_Downstream) ---
    # Clean unobstructed sleeve between right union nut (0.505) and right steel clamp (0.640)!
    bm_flow = bmesh.new()
    bm_add_cylinder(bm_flow, (0.576, PIPE_Y, PIPE_Z), PIPE_R + 0.0065, 0.118, axis='X', segments=28, bevel=0.003, mat_idx=0)
    finalize_mesh("Water_Flow_Downstream", bm_flow, mat=mat_flow)

    # --- D. Detailed Motorized Electric Servo Actuator Housing (Valve_Actuator) ---
    ACT_Y = PIPE_Y + 0.222  # +0.447
    bm_act = bmesh.new()
    # Brushed steel coupling spacer neck between ISO 5211 brass pad and actuator box
    bm_add_cylinder(bm_act, (VALVE_X, PIPE_Y + 0.160, PIPE_Z), 0.036, 0.022, axis='Y', segments=20, mat_idx=1)

    # Sculpted rounded-corner die-cast actuator housing (0.215 x 0.128 x 0.160)
    bm_add_rounded_plate(bm_act, (VALVE_X, ACT_Y, PIPE_Z), 0.215, 0.128, 0.160, corner_r=0.020, chamfer=0.008, corner_segs=6, mat_idx=0)
    # Stepped top lid cap with chamfer + 4 recessed stainless corner Allen bolts
    bm_add_rounded_plate(bm_act, (VALVE_X, ACT_Y + 0.066, PIPE_Z), 0.192, 0.014, 0.138, corner_r=0.016, chamfer=0.003, corner_segs=5, mat_idx=0)
    for bx in (-0.072, 0.072):
        for bz in (-0.048, 0.048):
            bm_add_cylinder(bm_act, (VALVE_X + bx, ACT_Y + 0.074, PIPE_Z + bz), 0.007, 0.006, axis='Y', segments=12, bevel=0.001, mat_idx=1)

    # Machined horizontal cooling ribs on left & right flanks of actuator
    for side in (-1.0, 1.0):
        for ri in range(-2, 3):
            bm_add_beveled_box(bm_act, (VALVE_X + side * 0.109, ACT_Y + ri * 0.020, PIPE_Z), (0.008, 0.008, 0.108), bevel=0.002, mat_idx=0)

    # Front brushed aluminum nameplate bezel + LED recess frame
    bm_add_rounded_plate(bm_act, (VALVE_X, ACT_Y, PIPE_Z + 0.081), 0.124, 0.068, 0.006, corner_r=0.008, chamfer=0.0015, corner_segs=4, mat_idx=1)

    # Waterproof PG11 cable gland (кабельный ввод-сальник) on right flank of actuator
    gx = VALVE_X + 0.118
    bm_add_hex_nut(bm_act, (gx, ACT_Y - 0.024, PIPE_Z), 0.018, 0.016, axis='X', mat_idx=2)
    bm_add_cylinder(bm_act, (gx + 0.018, ACT_Y - 0.024, PIPE_Z), 0.013, 0.022, axis='X', segments=14, bevel=0.003, mat_idx=2)
    # Rubber deck pass-through grommet solidly seated on podium deck where actuator cable terminates!
    bm_add_cylinder(bm_act, (VALVE_X + 0.165, DECK_Y + 0.008, PIPE_Z - 0.145), 0.018, 0.016, axis='Y', segments=16, bevel=0.004, mat_idx=2)

    # Vertical stainless output stem collar on top of actuator leading cleanly into Valve_Handle
    bm_add_cylinder(bm_act, (VALVE_X, ACT_Y + 0.080, PIPE_Z), 0.026, 0.022, axis='Y', segments=20, bevel=0.003, mat_idx=1)

    finalize_mesh("Valve_Actuator", bm_act, mat=[mat_actuator, mat_steel_satin, mat_epdm])

    # Shielded actuator power/control cable curving cleanly from PG11 gland straight into the deck grommet!
    create_tube_from_points(
        "Actuator_Cable",
        [[
            (VALVE_X + 0.136, ACT_Y - 0.024, PIPE_Z),
            (VALVE_X + 0.186, ACT_Y - 0.045, PIPE_Z - 0.025),
            (VALVE_X + 0.190, PIPE_Y + 0.020, PIPE_Z - 0.095),
            (VALVE_X + 0.165, DECK_Y + 0.004, PIPE_Z - 0.145),
        ]],
        radius=0.0075,
        mat=mat_epdm,
        bevel_res=4,
        curve_res=8,
    )

    # Actuator Status LED (separate named node for Three.js alarm color switch)
    bm_aled = bmesh.new()
    bm_add_beveled_box(bm_aled, (0.0, 0.0, 0.0), (0.056, 0.014, 0.006), bevel=0.002, mat_idx=0)
    finalize_mesh("Actuator_Led", bm_aled, mat=mat_act_led, loc_gltf=(VALVE_X, ACT_Y + 0.012, PIPE_Z + 0.085))

    # --- E. Separate Rotating Valve_Handle (PIVOT EXACTLY ON VERTICAL STEM AXIS!) ---
    # Pivot at (VALVE_X, ACT_Y + 0.094, PIPE_Z) = (0.370, 0.541, -0.020)
    # At rotation.y = 0 deg, lever aligns with +X pipe (OPEN). Rotating 90 deg closes valve!
    handle_pivot = make_empty("Valve_Handle", (VALVE_X, ACT_Y + 0.094, PIPE_Z))
    bm_h = bmesh.new()
    # Central machined hub boss
    bm_add_cylinder(bm_h, (0.0, 0.012, 0.0), 0.036, 0.032, axis='Y', segments=24, bevel=0.005, mat_idx=0)
    # Stainless steel center cap bolt
    bm_add_cylinder(bm_h, (0.0, 0.030, 0.0), 0.016, 0.006, axis='Y', segments=16, bevel=0.002, mat_idx=1)
    # Sculpted ergonomic wing/T-bar lever extending along +X (open) with rear counterweight nub
    bm_add_beveled_box(bm_h, (0.085, 0.022, 0.0), (0.215, 0.024, 0.038), bevel=0.007, segments=3, mat_idx=0)
    bm_add_beveled_box(bm_h, (-0.048, 0.022, 0.0), (0.068, 0.022, 0.034), bevel=0.006, segments=2, mat_idx=0)
    # Tapered grip ribs along lever handle
    for gi in range(4):
        bm_add_beveled_box(bm_h, (0.095 + gi * 0.022, 0.034, 0.0), (0.010, 0.004, 0.028), bevel=0.001, mat_idx=1)

    finalize_mesh("Valve_Handle_Mesh", bm_h, mat=[mat_handle_red, mat_steel], parent=handle_pivot)

    # --- Export GLB ---
    glb_path = os.path.join(PUBLIC_MODELS, "wls4_podium.glb")
    size_mb = export_glb(glb_path)

    # --- Studio Preview Render (full circular brass-rimmed podium visible!) ---
    setup_studio_render(
        scene,
        cam_pos_gltf=(0.10, 1.06, 2.28),
        target_gltf=(0.01, 0.21, 0.0),
        lens_mm=44.0,
        hdri_strength=1.25,
        bg_color=(0.15, 0.17, 0.20),
        samples=44,
    )
    render_preview(os.path.join(ASSETS_SRC, "preview_wls4.png"))
    return size_mb


# =============================================================================
# MAIN
# =============================================================================

def main():
    s1 = build_din_cabinet()
    s2 = build_mimipanel_suite()
    s3 = build_wls4_podium()
    total = s1 + s2 + s3
    print("\n========================================================")
    print(f"DONE! Total GLB size: {total:.3f} MB (budget <= 6.000 MB)")
    print(f"  din_cabinet.glb     : {s1:.3f} MB")
    print(f"  mimipanel_suite.glb : {s2:.3f} MB")
    print(f"  wls4_podium.glb     : {s3:.3f} MB")
    print("========================================================")


if __name__ == "__main__":
    main()
