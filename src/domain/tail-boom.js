// Small-angle cantilever. Dimensions from the trainer mesh and mass budget.
// Material proxy: Exel Ultralite hybrid tube, 70–90 GPa, 1800 kg/m³.
// The horizontal stabilizer attaches ahead of the fin and tube end.
export function boomCompliance(profile,modulus=80e9) {
  const {boomMass,trainer,tailArm,finArm,cg,tailMass}=profile;
  const R=.043, length=trainer.boom;
  const innerSquared=R*R-boomMass/(Math.PI*length*1800);
  const EI=modulus*Math.PI*(R**4-innerSquared**2)/4;
  const a=tailArm+cg-1.02, fin=finArm+cg-1.02;
  const finMass=tailMass*profile.finArea/(profile.tailArea+profile.finArea);
  // Integrate the slope influence of a load at station x:
  // x²/a² for x <= a, 2x/a - 1 beyond it.
  const tubeFactor=length/a-1+a/(3*length);
  return {EI,anglePerNewton:a*a/(2*EI),
    effectiveMass:tailMass+2*finMass*(fin/a-1)+boomMass*tubeFactor};
}
