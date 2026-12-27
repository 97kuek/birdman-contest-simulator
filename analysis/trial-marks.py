"""Build the two reusable race marks. Run from the project root.

blender -b --factory-startup --python-exit-code 1 -P analysis/trial-marks.py
"""
import gzip
import math
from pathlib import Path

import bpy
from mathutils import Color

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
NAVY, WHITE, ICE, RUBBER = 0x09375C, 0xFFFFF4, 0xB4E4E6, 0x0F2943
ORANGE, BLUE, GOLD = 0xFF5709, 0x007AFF, 0xFFCB32


def linear(hex_color):
    srgb = Color(tuple(((hex_color >> shift) & 255) / 255 for shift in [16, 8, 0]))
    return (*srgb.from_srgb_to_scene_linear(), 1.0)


def marker(name, turn):
    vertices, faces, pigment = [], [], []
    paint = ORANGE if turn else BLUE

    def shell(rows, n=24, origin=(0, 0), flutes=0):
        # Rings are (height above water, radius, colour up to the next ring).
        # Weld the seam and cap the two ends, including the submerged ballast.
        start = len(vertices)
        for k, (z, r, tint) in enumerate(rows):
            for j in range(n):
                theta = j * math.tau / n
                radius = r * (1 + (flutes if j % 4 == 0 else 0))
                vertices.append((origin[0] + radius * math.cos(theta),
                                 origin[1] + radius * math.sin(theta), z))
                if k:
                    a = start + (k - 1) * n
                    i, h = a + j, a + (j + 1) % n
                    faces.append((i, h, h + n, i + n))
                    pigment.append(rows[k-1][2])
        faces.extend([tuple(reversed(range(start, start+n))), tuple(range(len(vertices)-n, len(vertices)))])
        pigment.extend([rows[0][2], rows[-1][2]])

    shell([(-.52,.83,RUBBER),(-.27,1.24,NAVY),(.13,1.56,NAVY),(.32,1.59,WHITE),
           (.35,1.61,WHITE),(.51,1.61,NAVY),(.54,1.58,RUBBER),(.58,1.64,NAVY),
           (.67,1.64,NAVY),(.72,1.58,paint),(.89,1.48,paint),(1.05,1.29,WHITE),
           (1.08,1.23,WHITE),(1.1,.93,ICE),(1.15,.89,NAVY),(1.31,.86,NAVY),
           (1.35,.80,NAVY)],32)
    for i in range(8):
        theta = i * math.tau / 8
        shell([(1.074,.091,NAVY),(1.105,.091,ICE),(1.157,.072,WHITE)],
              6,(1.064*math.cos(theta),1.064*math.sin(theta)))
    if turn:
        shell([(1.32,.78,ORANGE),(1.42,.86,ORANGE),(1.54,.86,ORANGE),
               (2.88,.813,WHITE),(3.82,.78,ORANGE),(5.28,.729,WHITE),
               (6.22,.696,ORANGE),(7.68,.645,WHITE),(8.62,.612,ORANGE),
               (10.18,.56,ORANGE),(10.29,.53,NAVY),(10.43,.53,NAVY),
               (10.49,.46,WHITE),(10.57,.45,WHITE)],32,flutes=.019)
        shell([(10.48,.51,ORANGE),(10.65,.84,ORANGE),(10.9,1,ORANGE),
               (11.28,1.04,ORANGE),(11.66,.97,ORANGE),(11.90,.8,GOLD),
               (12.02,.61,GOLD),(12.08,.36,GOLD),(12.09,.22,GOLD)])
    else:
        shell([(1.29,.72,BLUE),(1.46,.69,BLUE),(1.62,.59,WHITE),
               (1.76,.57,BLUE),(2.15,.54,BLUE),(2.38,.45,BLUE),
               (3.63,.445,WHITE),(4.02,.44,BLUE),(4.43,.435,WHITE),
               (4.82,.43,BLUE),(5.53,.42,NAVY),(5.62,.39,WHITE),
               (5.82,.19,WHITE),(10.09,.135,BLUE),(10.17,.135,BLUE)],20)
        shell([(10.02,.26,NAVY),(10.16,.31,BLUE),(10.37,.32,BLUE),
               (10.48,.22,WHITE),(10.53,.115,WHITE)],16)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    assert not mesh.validate()
    colors = mesh.color_attributes.new(name='Livery', type='BYTE_COLOR', domain='CORNER')
    mesh.color_attributes.active_color = colors
    for face, tint in zip(mesh.polygons, pigment, strict=True):
        face.use_smooth = abs(face.normal.z) < .85
        rgb = linear(tint)
        for index in face.loop_indices:
            colors.data[index].color = rgb
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return obj


marker('outbound', True)
marker('timing', False)
folder = Path('assets/models').resolve()
# No images, cameras, lights or external material dependencies.
path = Path('.cache/trial-marks.glb').resolve()
path.parent.mkdir(exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', export_texcoords=False,
                          export_materials='NONE', export_vertex_color='ACTIVE', export_all_vertex_colors=True,
                          export_animations=False, export_cameras=False, export_lights=False)
(folder/'trial-marks.glb.gz').write_bytes(gzip.compress(path.read_bytes(), compresslevel=9, mtime=0))
