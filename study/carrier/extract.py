"""Blender --background --factory-startup --disable-autoexec -P study/carrier/extract.py -- path/to/Superhero_Male_FullBody.fbx"""
import sys, hashlib, struct
from pathlib import Path
import bpy, bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

path = Path(sys.argv[-1])
assert hashlib.sha256(path.read_bytes()).hexdigest() == '79344418d754a59730b79d1874752e9592143db34abe8adf138fa9a92a4768e9'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.fbx_import(filepath=str(path.resolve()))
obj=bpy.data.objects['SuperHero_Male']
mesh=obj.data
mesh.transform(obj.matrix_world)
# Smooth the athlete's anatomy once, before adapting the proportions.
mod=obj.modifiers.new('Smooth skin', 'SUBSURF')
mod.levels=1
obj.modifiers.move(len(obj.modifiers)-1,0)
for m in list(obj.modifiers):
    if m!=mod: obj.modifiers.remove(m)
bpy.context.view_layer.update()
body=obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
out=Path(__file__).with_name('athlete.bin').open('wb')
def save(points,tri):
    out.write(struct.pack('<HH',len(points),len(tri)))
    for p in points: out.write(struct.pack('<hhh',*(round(x*10000) for x in p)))
    for t in tri: out.write(struct.pack('<HHH',*t))
    print('baked',len(points),len(tri))
def slice_mesh(axis,start,end,filt):
    bm=bmesh.new()
    bm.from_mesh(body)
    bmesh.ops.delete(bm,geom=[p for p in bm.verts if not filt(p.co)],context='VERTS')
    for cut,sign in [(start,1),(end,-1)]:
        bmesh.ops.bisect_plane(bm,geom=list(bm.verts)+list(bm.edges)+list(bm.faces),
            plane_co=Vector(axis)*cut,plane_no=Vector(axis)*sign,clear_inner=True,dist=.00001)
    bmesh.ops.triangulate(bm,faces=list(bm.faces))
    bm.verts.index_update()
    save([(v.co.x,v.co.z,-v.co.y) for v in bm.verts],[tuple(v.index for v in f.verts) for f in bm.faces])
    bm.free()
# Use one side for both limbs. Hands, shoe soles and anchor positions come from the simulator.
slice_mesh((1,0,0),.302,.717,lambda v:v.z>1.27)
slice_mesh((0,0,1),.225,.82,lambda v:v.x>0)
# Resample the sculpt in radial strips to soften the eye sockets and support
# the new stylized facial controls without retaining the internal mouth mesh.
import math
bvh=BVHTree.FromPolygons([v.co for v in body.vertices],[list(p.vertices) for p in body.polygons])
def scan(rows,low,high,center):
    pts=[]
    for j in range(rows):
        z=low+(high-low)*j/(rows-1)
        for k in range(64):
            a=k*math.pi/32
            d=Vector((math.sin(a),math.cos(a),0))
            q=Vector((0,center,z))
            loc,*_=bvh.ray_cast(q+d*.245,-d,.245)
            p=loc if loc is not None else q
            pts.append((p.x,z,-p.y))
    save(pts,[])
scan(48,1.58,1.807,0)
scan(32,1.008,1.465,-.015)
out.close()
