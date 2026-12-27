import { BufferGeometry, Float32BufferAttribute } from 'three';

// Cross-sections normal to the exposed carbon posts. The front tube stands
// over the crank, the rear one rakes aft to the tailboom. Shape and fillet
// dimensions are visual estimates from the 2023 Windnauts side elevation.
const posts = [
  { foot: .552, station: -1.04, rake: 0, chord: .191, radius: .035 },
  { foot: 1.003, station: .72, rake: .43 / 1.60, chord: .175, radius: .033 },
];
const shaftY = 1.375, shaftRadius = .055;
// Span fraction, chord and thickness scales, baked junction shading.
const sections = [
  [-1,.93,.97,.66],
  [0,1.47,1.62,.73],[.016,1.25,1.29,.91],[.047,1.09,1.09,.98],
  [.115,1,1,1],[.77,1,1,1],[.90,1.02,1.02,.98],
  [.955,1.10,1.09,.94],[.985,1.25,1.21,.87],[1,1.40,1.44,.73],
  [2,1,1,.66],
];

let fairings;
export function strutFairings() {
  if (fairings) return fairings;
  const vertices = [], colours = [], indices = [];
  const steps = 24;
  for (const {foot,station,rake,chord,radius} of posts) {
    for (const [fraction,length,width,light] of sections) {
      for (let i=0; i<=steps; i++) {
        // A rounded leading edge, maximum thickness at 1/3 chord and a
        // sharp trailing edge. Duplicate only the trailing edge for normals.
        const a = Math.PI * (i / steps - .5);
        const u = Math.sin(a) ** 2;
        const x = radius * width * 1.5 * Math.sqrt(3) * Math.sin(a) * (1-u);
        const along = chord * length * (u - 1/3);
        const baseZ = station + (foot-shaftY)*rake + along;
        // Fit each fillet to the sloping foam/canopy junction below and the
        // underside of the circular shaft above. Overlap just inside both.
        const bottom = foot + (rake ? -.18*Math.max(0,baseZ-.71) - .03*Math.min(0,baseZ-.71)
          : (baseZ < -1.03 ? .57 : .46) * (baseZ+1.03)) - (rake ? 5 : 3)*x*x;
        const top = shaftY - Math.sqrt(Math.max(0,shaftRadius**2 - x*x)) + .004;
        // Slip a short skirt into the cowl. Through a transparent canopy,
        // an open seam here exposes the black axle at the base of the post.
        const y = fraction<0 ? foot-.14 : fraction>1 ? shaftY : bottom + (top-bottom)*fraction;
        const z = station + (y-shaftY)*rake + along;
        const k = vertices.length / 3;
        vertices.push(x,y,z);
        // Cooler return on the trailing seam. The root sits below the
        // transparent cover and takes on a little of its blue tint.
        const edge=.17*u*u;
        const shade=1-light;
        colours.push(light*(1-edge),light*(1-.65*edge)+.14*shade,light*(1-.29*edge)+.27*shade);
        if (i && fraction>=0) {
          const j = k-steps-1;
          indices.push(j-1,k-1,k, j-1,k,j);
        }
      }
    }
  }
  fairings = new BufferGeometry();
  fairings.setAttribute('position', new Float32BufferAttribute(vertices,3));
  fairings.setAttribute('color', new Float32BufferAttribute(colours,3));
  fairings.setIndex(indices);
  fairings.computeVertexNormals();
  return fairings;
}
