import { clamp } from './simulation.js';
// Reduced-order response of an outer panel still attached by film and wires.
// Fold is signed and normalized to the angle shared by the mesh and contact hull.
import { wingFoldDirection } from './wing-contact.js';
import { GRAVITY } from './units.js';

const MAX_ANGLE = Math.PI / 3;
const RESPONSE_SECONDS = .045;
// Effective buoyant area and mass of a flooded outer panel are unmeasured.
// At 0.10 m immersion the restoring acceleration balances its own weight.
const FLOAT_DRAFT = .10;

export function waterWing(wing, side, halfSpan, hinge) {
  const key = side < 0 ? 'left' : 'right';
  const arm = halfSpan - hinge;
  let failed = wing?.failedSide === key || wing?.failedSide === 'both';
  let fold = wingFoldDirection(wing, key), rate = 0, waterMoment = 0, waterSupport = 0;
  let failureMode = null;
  return {
    get failed() { return failed; },
    get failureMode() { return failureMode; },
    get fold() { return fold; },
    position(x, up) {
      const span = Math.max(0, Math.abs(x) - hinge);
      return {
        x: x + side * span * (Math.cos(MAX_ANGLE) - 1) * Math.abs(fold),
        up: up + span * Math.sin(MAX_ANGLE) * fold,
      };
    },
    advance(moment, support, airFraction, tipHeight, bank, pitch, dt) {
      // Filter the applied water load through a short structural response.
      // A wet vertex alone transmits no finite load.
      const response = -Math.expm1(-dt / RESPONSE_SECONDS);
      waterMoment += (moment - waterMoment) * response;
      waterSupport += (support - waterSupport) * response;
      const combined = (wing?.[key + 'Moment'] ?? 0) * airFraction + waterMoment;
      const bending = Math.abs(combined) / (wing?.limitMoment ?? Infinity);
      const tension = ((wing?.[key + 'Support'] ?? 0) * airFraction + waterSupport) / (wing?.supportCapacity ?? Infinity);
      if (!failed && Math.max(bending, tension) >= 1) {
        failureMode = tension > bending ? 'support' : 'bending';
        failed = true;
      }
      if (!failed) return;

      // Gravity lowers a free panel. At the waterline displacement and drag
      // oppose further immersion. Tip height uses this panel's current fold.
      const angle = fold * MAX_ANGLE;
      const gravity = -1.5 * GRAVITY / arm * Math.cos(angle - side * bank) * Math.cos(pitch);
      const immersion = Math.max(0, -tipHeight);
      const buoyancy = (1.5 * GRAVITY / arm) * immersion / FLOAT_DRAFT;
      const damping = 1.2 + 5 * clamp(immersion / .10, 0, 1);
      rate += (gravity + buoyancy - damping * rate) * dt;
      const next = clamp(angle + rate * dt, -MAX_ANGLE, MAX_ANGLE);
      if (Math.abs(next) === MAX_ANGLE) rate = 0;
      fold = next / MAX_ANGLE;
    },
  };
}
