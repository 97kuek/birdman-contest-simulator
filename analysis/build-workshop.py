"""Create the original assembly-shop furnishings and export a compact local preview.
Run with Blender --background --factory-startup --python analysis/build-workshop.py.
"""
import bpy
import bmesh
from pathlib import Path
from mathutils import Vector, Matrix
from math import pi, cos, sin
from tempfile import TemporaryDirectory
import gzip

root = Path(__file__).resolve().parents[1]
source = root / 'models/workshop.blend'
target = root / 'assets/models/workshop.glb.gz'
if source.exists():
    raise RuntimeError('Use the edited workshop.blend for re-export. This builder is for the first creation only.')
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.name = 'Assembly shop'
steel, iron, wood, amber, red, white, teal, black = (
    '919997', '353e44', 'cd9b62', 'f0aa23', 'b62c17', 'dedcd2', '27646c', '181b1d')
materials = {}
def mat(c):
    if c not in materials:
        m=bpy.data.materials.new(c)
        m.diffuse_color=(*[(int(c[i:i+2],16)/255)**2.2 for i in (0,2,4)],1)
        m.roughness=.36 if c in (teal,red,steel) else .7
        m.metallic=.6 if c in (steel,iron) else .04
        m.use_nodes=True
        inputs=m.node_tree.nodes.get('Principled BSDF').inputs
        inputs['Base Color'].default_value=m.diffuse_color
        inputs['Roughness'].default_value=m.roughness
        inputs['Metallic'].default_value=m.metallic
        materials[c]=m
    return list(materials).index(c)

# Keep generator coordinates in renderer metres, with Y up and +Z toward the doors.
def point(x,y,z):
    return Vector((x,-z,y))

def box(c,x,y,z,w,h,d,tilt=0):
    matrix=Matrix.Translation(point(x,y,z)) @ Matrix.Rotation(tilt,4,'Y') @ Matrix.Diagonal((w,d,h,1))
    first=len(bm.faces)
    bmesh.ops.create_cube(bm,size=1,matrix=matrix)
    bm.faces.ensure_lookup_table()
    for i in range(first,len(bm.faces)):
        bm.faces[i].material_index=mat(c)

def rod(c,a,b,r,n=12):
    delta=point(*b)-point(*a)
    first=len(bm.faces)
    matrix=Matrix.Translation((point(*a)+point(*b))*.5) @ delta.to_track_quat('Z','Y').to_matrix().to_4x4()
    bmesh.ops.create_cone(bm,cap_ends=True,segments=n,radius1=r,radius2=r,depth=delta.length,matrix=matrix)
    bm.faces.ensure_lookup_table()
    for i in range(first,len(bm.faces)):
        bm.faces[i].material_index=mat(c)

def finish(name, bevel=0):
    global bm
    mesh=bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    bm=bmesh.new()
    obj=bpy.data.objects.new(name,mesh)
    scene.collection.objects.link(obj)
    for m in materials.values():
        mesh.materials.append(m)
    if bevel:
        mod=obj.modifiers.new('Edge radius','BEVEL')
        mod.width=bevel
        mod.segments=1
        mod.angle_limit=.65
        mod.use_clamp_overlap=False
    return obj

bm=bmesh.new()
# A cast column drill with quill, chuck, depth stop, spindle table and hand feed.
x,z=-5.2,4.8
box(iron,x,.99,z,.42,.08,.52)
rod(steel,(x,1,z+.16),(x,1.94,z+.16),.053,20)
box(teal,x,1.37,z,.335,.054,.48)
box(iron,x,1.406,z-.06,.3,.018,.3)
for i in range(-2,3):
    box(black,x+i*.05,1.416,z-.06,.014,.003,.26)
box(teal,x,1.82,z,.32,.29,.61)
box(amber,x,2,z,.38,.11,.76)
rod(steel,(x,1.53,z-.18),(x,1.72,z-.18),.052,16)
rod(iron,(x,1.49,z-.18),(x,1.59,z-.18),.044)
rod(black,(x,1.43,z-.18),(x,1.5,z-.18),.008)
box(black,x,1.82,z-.31,.11,.14,.04)
box(red,x,1.83,z-.34,.067,.064,.04)
for i in range(3):
    a=i*2*pi/3
    p=(x+.27,1.8+.245*sin(a),z+.245*cos(a))
    rod(steel,(x+.16,1.8,z),p,.012)
    rod(iron,p,(p[0]+.025,p[1]+.05*sin(a),p[2]+.05*cos(a)),.027)
finish('Bench drill',.003)

# Oak bench, vice, drawers, peg rail, wrenches and clamps.
for x in (-5.8,5.8):
    z=4.8
    box(wood,x,.891,z,3,.10,1)
    box(wood,x,.23,z,2.9,.055,.9)
    for a in (-1.38,1.38):
        for b in (-.39,.39):
            box(iron,x+a,.45,z+b,.075,.90,.075)
            box(black,x+a,.042,z+b,.11,.082,.11)
    for i in range(4):
        box(teal,x-1,.32+i*.144,z-.04,.72,.134,.78)
        box(steel,x-1,.32+i*.144,z-.45,.28,.03,.05)
    box('b49468',x,1.39,z+.45,2.93,.85,.038)
    for h in (1.06,1.74):
        box(iron,x,h,z+.41,2.92,.033,.048)
    for i in range(12):
        a=x-1.31+i*.105
        rod(steel,(a,1.28+i*.023,z+.37),(a,1.68,z+.37),.013,8)
        rod(iron,(a,1.67,z+.34),(a,1.67,z+.4),.039-i*.001)
        rod(red if i%3==0 else amber,(a,1.27+i*.023,z+.37),(a,1.38+i*.023,z+.37),.025)
    for i in range(3):
        box(steel,x+.93+i*.18,1.43,z+.38,.027,.54,.04)
        for h in (1.19,1.69):
            box(red,x+.93+i*.18,h,z+.32,.046,.055,.17)
    box(iron,x-1.2,1.02,z-.36,.24,.16,.32)
    for b in (-.54,-.36):
        box(teal,x-1.2,1.13,z+b,.25,.14,.067)
        box(steel,x-1.2,1.206,z+b,.26,.02,.072)
    rod(steel,(x-1.2,.84,z-.64),(x-1.2,1.23,z-.64),.014)
    rod(iron,(x-1.2,1.04,z-.67),(x-1.2,1.04,z-.44),.035)
    box(white,x-.49,.95,z-.09,.86,.011,.51,-.004)
    for i in range(4):
        box('46697a',x-.5,.958,z-.28+i*.10,.63,.003,.009)
finish('Assembly benches and hand tools',.001)

# Partial wing under construction. Profiled plywood ribs, main spar and workshop jigs.
for x in [5.8+i*.115 for i in range(13)]:
    outline=[]
    for i in range(20):
        a=2*pi*i/20
        outline.append((x,1.12+.061*sin(a)+.016*sin(a)**2,4.72+.36*cos(a)))
    for a,b in zip(outline,outline[1:]+outline[:1]):
        rod(wood,a,b,.009,6)
    box(wood,x,1.1,4.66,.025,.11,.02)
rod(black,(5.55,1.12,4.63),(7.34,1.12,4.63),.032)
for x in (5.83,6.94):
    box(amber,x,1,4.66,.07,.12,.19)
finish('Rib jig and carbon spar')

# Suspended ventilation trunks with flanges, hangers and outlet grilles.
for x in (-13,13):
    rod(steel,(x,6.29,-13.95),(x,6.29,7.75),.31,24)
    for z in (-13.5,-10.8,-8.1,-5.4,-2.7,0,2.7,5.4):
        rod(iron,(x,6.29,z-.043),(x,6.29,z+.043),.333,24)
        for s in (-1,1):
            rod(iron,(x+.35*s,5.91,z),(x+.35*s,9.5,z),.017)
        box(iron,x,5.91,z,.79,.057,.077)
        box(steel,x,5.96,z+1,.46,.19,.84)
        for n in range(9):
            box(iron,x,5.86,z+.68+n*.08,.41,.022,.038)
finish('Ventilation')
for x in (-6.1,6.1):
    for y in (5.0,):
        rod(iron,(x,y,13.55),(x,y,13.97),.68,32)
        for n in range(6):
            a=n*pi/3
            box(steel,x+.325*cos(a),y+.325*sin(a),13.51,.56,.15,.05,a+.29)
        rod(steel,(x,y,13.35),(x,y,13.49),.11,16)
        for i in range(-6,7):
            h=(.69**2-(i*.1)**2)**.5
            rod(black,(x+.1*i,y-h,13.32),(x+.1*i,y+h,13.32),.008,6)
finish('Exhaust fans')
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(source),compress=True)
with TemporaryDirectory() as tmp:
    f=Path(tmp)/'shop.glb'
    bpy.ops.export_scene.gltf(filepath=str(f),export_apply=True,export_animations=False,export_cameras=False)
    target.write_bytes(gzip.compress(f.read_bytes(),compresslevel=9,mtime=0))
print(target,target.stat().st_size)
