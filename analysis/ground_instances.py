"""Seat the small shoreline and runway props on the visible Blender ground."""
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def rooted_parts(mesh):
    """Each pebble or blade needs a point under and a point above the surface."""
    adjacent = [[] for _ in mesh.vertices]
    for edge in mesh.edges:
        a, b = edge.vertices
        adjacent[a].append(b)
        adjacent[b].append(a)
    seen = set()
    for i in range(len(adjacent)):
        if i in seen:
            continue
        stack, points = [i], []
        while stack:
            j = stack.pop()
            if j in seen:
                continue
            seen.add(j)
            points.append(mesh.vertices[j].co.copy())
            stack.extend(adjacent[j])
        # Seed heads have no root of their own.
        if min(v.z for v in points) < 0 < max(v.z for v in points):
            yield points


def ground_bvh(collection, field):
    """Work in the local coordinates of the editable point field."""
    inverse = field.matrix_world.inverted()
    vertices, triangles = [], []
    for obj in collection.all_objects:
        if obj.type != 'MESH' or not (obj.name == 'DEM_runway' or
                                      any(m and m.get('grainScale') for m in obj.data.materials)):
            continue
        mesh = obj.data
        matrix = inverse @ obj.matrix_world
        start = len(vertices)
        vertices.extend(matrix @ v.co for v in mesh.vertices)
        mesh.calc_loop_triangles()
        triangles.extend([start+i for i in tri.vertices] for tri in mesh.loop_triangles)
    return BVHTree.FromPolygons(vertices, triangles, all_triangles=True)


def footprint(points):
    """Local XZ centre and half-widths for soft occlusion in glTF axes."""
    bounds = []
    for axis in (0, 1):
        coords = [p[axis] for p in points]
        bounds.append(((max(coords)+min(coords)) / 2, (max(coords)-min(coords)) / 2))
    (x, rx), (y, ry) = bounds
    return [round(d, 5) for d in (x, -y, rx, ry)]


def offsets():
    yield Vector((0, 0, 0))
    for distance in (.08, .16, .32, .48, .64, .8):
        for x, y in [(0, 1), (0, -1), (1, 0), (-1, 0)]:
            yield Vector((distance*x, distance*y, 0))


def seat_instances(collection, field, prototype, rows):
    ground = ground_bvh(collection, field)
    parts = list(rooted_parts(prototype.data))
    if not parts:
        raise ValueError(f'No rooted geometry on {prototype.name}')
    up = Vector((0, 0, 1))
    is_grass = any(m and m.get('flexHeight') for m in prototype.data.materials)
    # Allow for the runway DEM's 5 mm simplification tolerance.
    min_depth = min(-min(p.z for p in part) for part in parts)
    pads = [footprint([p for part in parts for p in part if p.z < 0])] if is_grass else [
        footprint(part) for part in parts]

    def straddles(part, transform, anchor, margin):
        below = above = False
        for vertex in part:
            point = anchor + transform @ vertex
            hit = ground.ray_cast(point + 2 * up, -up, 4)[0]
            if hit is None:
                continue
            below |= point.z < hit.z - margin
            above |= point.z > hit.z + margin
            if below and above:
                return True
        return False

    moved = 0
    for index, (position, rotation, scale) in enumerate(rows):
        # Keep the artist's yaw. If the group straddles a bank, look for a
        # nearby spot where every component reaches the ground.
        margin = .006 if is_grass else min(.001, min_depth * scale.z * .4)
        for offset in offsets():
            anchor, normal, _, _ = ground.ray_cast(position + offset + 2 * up, -up, 4)
            if anchor is None:
                continue
            if normal.z < 0:
                normal.negate()
            aligned = (rotation @ up).rotation_difference(normal) @ rotation
            transform = aligned.to_matrix()
            for axis in range(3):
                transform.col[axis] *= scale[axis]
            if all(straddles(part, transform, anchor, margin) for part in parts):
                rows[index] = (anchor, aligned, scale)
                moved += offset.length > 0
                break
        else:
            raise ValueError(f'No ground contact for {prototype.name} at {position}')
    print(f'{prototype.name}: seated {len(rows)} groups with {len(parts)} roots each, shifted {moved}')
    return pads
