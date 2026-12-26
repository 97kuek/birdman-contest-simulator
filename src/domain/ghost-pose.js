export function ghostAt(points,t) {
  if (t < 0 || t >= points.at(-1)[0]) return null;
  let i = Math.min(Math.floor(t*4),points.length-2);
  while (i > 0 && points[i][0] > t) i--;
  while (i < points.length-2 && points[i+1][0] < t) i++;
  const a=points[i], b=points[i+1], f=(t-a[0])/Math.max(.001,b[0]-a[0]);
  return a.map((v,j)=>v+(b[j]-v)*f);
}
