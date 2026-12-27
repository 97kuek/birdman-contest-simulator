// Widths alter the garment and the silhouette, never the IK anchors.
// Both the walking and the prone pilot use slot 10.
const uniforms={
  ryukai:['#00adaf','#122949','#5ef5d4','#067090'],
  qx25:['#ff9621','#152f56','#ffe070','#be471e'],
  custom:['#ff6449','#312943','#ffc53d','#b12a44'],
  nagoya:['#008373','#123850','#ffd047','#075448'],
  ren:['#df4259','#2c213e','#ffcd60','#9f213c'],
};

// hair style, hair colour, skin, iris, jaw, eyes, spacing, lift, brow,
// smile, shoulder, waist, limb girth, accessory
const people=[
  ['crest','#312138','#cb764b','#9b5126',1.08,.85,.055,.006,1.26,1.12,1.10,1.13,1.14,''],
  ['bob','#823e2c','#ffc698','#598a78',.94,1.06,.057,-.001,.71,.91,.96,.92,.91,'specs'],
  ['swept','#603339','#ffb47c','#be6542',1,1,.056,.002,1,1,1,1,1,'band'],
  ['ponytail','#24243e','#ed9768','#456daa',.94,1.03,.054,.005,.86,1.05,.93,.89,.88,'stud'],
  ['coils','#332030','#9a4c35','#cd7437',1.04,.97,.058,-.002,1.07,1.17,1.07,1.03,1.08,''],
  ['part','#1a2332','#edb187','#35608d',.96,.79,.052,.003,.92,.92,.99,.94,.95,'specs'],
  ['bun','#95472a','#faab75','#868636',1.02,1.11,.059,-.001,.79,.96,.94,.98,.93,'freckles'],
  ['crop','#302331','#b76549','#813e24',1.09,.91,.054,.004,1.19,1.07,1.11,1.08,1.11,'band'],
  ['braids','#522942','#ffbf94','#90614d',.93,1.08,.055,.003,.76,.84,.94,.90,.90,'stud'],
  ['waves','#985538','#e59366','#267a7b',1.01,.88,.058,.002,.94,1.08,1.04,.97,1.02,'freckles'],
  ['helmet','#312032','#dd8659','#914822',.99,.93,.054,.005,1.07,1.02,1.02,.95,.98,''],
  ['cap','#21334c','#bf734b','#75402e',1.08,.81,.056,.001,1.16,.99,1.08,1.12,1.07,'shades'],
];
// Preserve the three launch rig heights across transport, workshop and race.
export const stature=[1.035,.985,.98,1.01,1.017,.995,.966,1.024,.973,1.009,1,.993];
export function profile(slot,team='ryukai'){
  const [sea,navy,mint,shade]=uniforms[team];
  const [style,hair,skin,iris,jaw,eyes,spacing,lift,brow,smile,shoulder,waist,girth,accent]=people[slot];
  const person={slot,style,hair,skin,iris,jaw,eyes,spacing,lift,brow,smile,shoulder,waist,girth,accent,sea,navy,mint,shade};
  if(slot===10 && team==='qx25')Object.assign(person,{hair:'#5c2b21',skin:'#f3b082',iris:'#366689',jaw:.94,eyes:1.09,brow:.84,shoulder:.95,waist:.93,girth:.9});
  if(slot===10 && team==='ren')Object.assign(person,{hair:'#342138',skin:'#d98d62',iris:'#693b28',jaw:1.08,eyes:.96,brow:1.08,shoulder:1.04,waist:.96});
  if(slot===10 && team==='custom')Object.assign(person,{hair:'#1c2631',skin:'#ffbf90',iris:'#348680',jaw:1.04,eyes:.89,spacing:.058,lift:.002,shoulder:1.06,waist:1.02,girth:1.03});
  if(slot===10 && team==='nagoya')Object.assign(person,{hair:'#252134',skin:'#eeb282',iris:'#624032',jaw:.97,eyes:1.06,brow:1.14,shoulder:.98});
  return person;
}
