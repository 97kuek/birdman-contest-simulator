import { GRAVITY } from './units.js';

// Generated from both legs in the exported Blender rig (analysis/ren-crank-inertia.js).
// Cosine/sine pairs. Even orders: crank inertia (kg m²), weight moments
// up and aft (N m), pitch angular momentum per unit crank speed (kg m²).
export const meanCrankInertia = .21347022;
const harmonics = [
  [.01261441, .10438531, 1.12601714, .02759557, .15586135, -1.49537634, .04079350, -.09388182],
  [-.00080891, -.01209034, -.08145149, -.02380434, -.01373243, .04721774, -.00868516, .01653425],
  [.00089265, .00229613, .01140047, .00642271, .00097214, -.00333298, .00242953, -.00324810],
  [-.00024714, -.00059057, -.00171923, -.00147123, -.00012668, .00040111, -.00066006, .00062907],
  [.00004833, .00015989, .00026433, .00032805, .00002758, -.00006328, .00017548, -.00011684],
  [-.00000661, -.00004283, -.00003955, -.00007302, -.00000689, .00001098, -.00004567, .00001987],
];
// Odd orders: lateral first moment (kg m), roll and yaw momentum per unit speed.
const alternating = [
  [.00016367, -.00186450, .12342945, .16376394, -.15068727, -.05916222],
  [-.00002477, .00009327, -.01482408, -.00484639, -.00238489, .00274797],
  [.00000204, -.00000438, .00226440, .00114154, .00018586, .00013748],
  [-.00000014, .00000020, -.00040368, -.00029453, -.00000122, -.00006783],
  [.00000001, -.00000001, .00007615, .00007927, -.00000448, .00001625],
  [0, 0, -.00001407, -.00002120, .00000176, -.00000353],
];
const meanPitch = -.12459426;

// Resolve gravity in the pilot frame. The drive assumes sagittal motion.
// Derivatives are per radian at the input shaft, after the speed increase.
export function legModel(crankAngle, ratio, pitch = 0, bank = 0) {
  const up = Math.cos(pitch) * Math.cos(bank), aft = -Math.sin(pitch);
  return travel => {
    const phase = 2 * (crankAngle + travel / ratio);
    const re = Math.cos(phase), im = Math.sin(phase);
    let c = re, s = im;
    let inertia = meanCrankInertia, potential = 0, dInertia = 0, dPotential = 0;
    for (let i = 0; i < harmonics.length; i++) {
      const h = harmonics[i], n = 2 * (i + 1) / ratio;
      const x = up * h[2] + aft * h[4], y = up * h[3] + aft * h[5];
      inertia += c * h[0] + s * h[1];
      potential += c * x + s * y;
      dInertia += n * (c * h[1] - s * h[0]);
      dPotential += n * (c * y - s * x);
      const next = c * re - s * im;
      s = s * re + c * im;
      c = next;
    }
    return { inertia: inertia / ratio ** 2, potential, dInertia: dInertia / ratio ** 2, dPotential };
  };
}

// Body frame (forward, right, down), relative to the cycle-average CG.
// Differentiate the first moments analytically to get the linear momentum.
export function legMomentum(angle, speed, out = {}) {
  const re = Math.cos(angle), im = Math.sin(angle);
  let c = re, s = im;
  let x = 0, y = 0, z = 0, px = 0, py = 0, pz = 0;
  let roll = 0, pitch = meanPitch, yaw = 0;
  for (let i = 0; i < harmonics.length; i++) {
    const a = alternating[i], h = harmonics[i], n = 2*(i+1);
    y += c*a[0] + s*a[1];
    py += (n-1)*(c*a[1] - s*a[0]);
    roll += c*a[2] + s*a[3];
    yaw += c*a[4] + s*a[5];
    const evenC = c*re - s*im, evenS = s*re + c*im;
    c = evenC;
    s = evenS;
    x -= c*h[4] + s*h[5];
    z -= c*h[2] + s*h[3];
    px -= n*(c*h[5] - s*h[4]);
    pz -= n*(c*h[3] - s*h[2]);
    pitch += c*h[6] + s*h[7];
    c = evenC*re - evenS*im;
    s = evenS*re + evenC*im;
  }
  out.x = x / GRAVITY;
  out.y = y;
  out.z = z / GRAVITY;
  out.px = px * speed / GRAVITY;
  out.py = py * speed;
  out.pz = pz * speed / GRAVITY;
  out.roll = roll * speed;
  out.pitch = pitch * speed;
  out.yaw = yaw * speed;
  return out;
}
