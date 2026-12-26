// Unloaded axles coast silently. A short skip can load one wheel
// while the flight controller is still in its airborne phase.
export function rollingSound({
  frontLoadN = 0, rearLoadN = 0, frontPavedFraction = 1, rearPavedFraction = 1,
  frontRimSpeed = 0, rearRimSpeed = 0, wheelLoad = 0,
}) {
  const front = frontLoadN * frontPavedFraction, rear = rearLoadN * rearPavedFraction;
  const paved = front + rear;
  return {
    wheelLoad: paved ? wheelLoad * paved / (frontLoadN + rearLoadN) : 0,
    wheelSpeed: paved ? (front * Math.abs(frontRimSpeed) + rear * Math.abs(rearRimSpeed)) / paved : 0,
  };
}
