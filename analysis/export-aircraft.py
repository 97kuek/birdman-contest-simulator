"""Run Blender in background with an aircraft .blend open and this script.

Edit the collection, named pivots, vertex groups and wing shape keys in Blender.
The viewer, collision tests and flight analyses consume the same exported GLB.
"""
import gzip
import json
import struct
from pathlib import Path
from tempfile import TemporaryDirectory

import bmesh
import bpy
from mathutils import Matrix

scene = bpy.context.scene
name = scene["aircraft_id"]
root = Path(bpy.data.filepath).resolve().parents[1]
assembly = bpy.data.collections[scene["aircraft_collection"]]
# Keep the linked, editable hardware in the .blend. For this background
# export, combine its fixed parts and keep the live display on a separate mesh.
mount = bpy.data.objects["cockpit-display-mount"]
instrument = mount.instance_collection
mount.instance_type = "NONE"
mount.instance_collection = None
# Join in the linked instrument's coordinates, before attaching to a particular
# aircraft. Both gliders must export a byte-identical optional detail model.
detail = "instrument-gps" if name == "ren" else "instrument-air-data"


def combine(parts):
    bpy.ops.object.select_all(action="DESELECT")
    objects = []
    for part in parts:
        obj = bpy.data.objects.new(part.name, part.data)
        mount.users_collection[0].objects.link(obj)
        obj.matrix_world = Matrix.Translation(-instrument.instance_offset) @ part.matrix_world
        obj.select_set(True)
        objects.append(obj)
    body = objects[0]
    body.data = body.data.copy()
    bpy.context.view_layer.objects.active = body
    if len(objects) > 1:
        bpy.ops.object.join()
    return body


def attach(obj, part_name):
    obj.name = part_name
    obj["excludeFromHull"] = True
    obj.parent = mount


parts = list(instrument.all_objects)
if not all(p.type == "MESH" for p in parts):
    raise ValueError("Instrument parts must be meshes")
screen, = [p for p in parts if p.get("partName") == "cockpit-screen"]
parts.remove(screen)
hardware = combine(parts)
hardware.name = detail
with TemporaryDirectory() as directory:
    glb = Path(directory) / (detail + ".glb")
    bpy.ops.export_scene.gltf(filepath=str(glb), use_selection=True, export_extras=False,
                              export_animations=False, export_materials="EXPORT")
    target = root / "assets" / "models" / (detail + ".glb.gz")
    target.write_bytes(gzip.compress(glb.read_bytes(), compresslevel=9, mtime=0))
bpy.data.objects.remove(hardware, do_unlink=True)

# Keep the casing, jaws and support in one draw. Omit sub-4 mm layers
# and fittings smaller than 24 mm. The screen is shared by both levels.
attach(combine([screen]), "cockpit-screen")
body = combine(p for p in parts if min(p.dimensions) > .004 and max(p.dimensions) > .024)
attach(body, "cockpit-instrument-hardware")
body["detailAsset"] = detail
bm = bmesh.new()
bm.from_mesh(body.data)
bmesh.ops.dissolve_limit(bm, angle_limit=.36, verts=list(bm.verts), edges=list(bm.edges))
for face in bm.faces:
    face.material_index = 0
bm.to_mesh(body.data)
bm.free()
body.data.materials.clear()
mat = bpy.data.materials.new("Instrument | graphite shell")
mat.diffuse_color = (.025, .033, .042, 1)
body.data.materials.append(mat)
body.data.update()

bpy.ops.object.select_all(action="DESELECT")
for obj in assembly.all_objects:
    if obj.get("wingSide"):
        keys = obj.data.shape_keys.key_blocks
        if list(keys.keys())[1:] != ["Bend", "Twist", "FoldUp", "FoldDown"]:
            raise ValueError(f"{obj.name}: expected bend, twist and both fold targets")
        if any(abs(key.value) > 1e-6 for key in list(keys)[1:]):
            raise ValueError(f"{obj.name}: save the unloaded wing before export")
    obj.select_set(True)
with TemporaryDirectory() as directory:
    glb = Path(directory) / (name + ".glb")
    bpy.ops.export_scene.gltf(
        filepath=str(glb), use_selection=True, export_extras=True, export_animations=False,
        export_morph=True, export_morph_normal=True, export_materials="EXPORT",
        export_vertex_color="ACTIVE", export_all_vertex_colors=False,
    )
    target = root / "assets" / "models" / ("aircraft-" + name + ".glb.gz")
    # Blender stores translations as float32. Express the authored rig datums
    # in micrometres so simulation seeks can reproduce exact decimal stations.
    binary = glb.read_bytes()
    json_size = struct.unpack_from("<I", binary, 12)[0]
    model = json.loads(binary[20:20 + json_size])
    for node in model["nodes"]:
        if "translation" in node:
            node["translation"] = [round(v, 6) for v in node["translation"]]
    document = json.dumps(model, separators=(",", ":"), ensure_ascii=False).encode()
    document += b" " * (-len(document) % 4)
    chunk = binary[20 + json_size:]
    binary = struct.pack("<4sIII4s", b"glTF", 2, 20 + len(document) + len(chunk), len(document), b"JSON") + document + chunk
    target.write_bytes(gzip.compress(binary, compresslevel=9, mtime=0))
    print(f"{target.name}: {target.stat().st_size:,} bytes")
