export const times=Array.from({length:62},(_,i)=>(i+1)/4);
export const median=values=>{
  const a=values.toSorted((x,y)=>x-y);
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;
};
export const rms=a=>Math.sqrt(a.reduce((sum,v)=>sum+v*v,0)/a.length);
export const round=x=>+x.toFixed(3);
export function observations(records,origin=3.9) {
  const bins=times.map(t=>records.filter(r=>Math.abs(r.time-origin-t)<=.25));
  const sample=trace=>bins.map(bin=>median(bin.map(r=>{
    const j=(r.time-origin)*20,i=Math.floor(j);
    return trace[i]+(trace[i+1]-trace[i])*(j-i);
  })));
  const series=key=>bins.map(bin=>median(bin.map(r=>r[key])));
  return {sample,pitch:series('pitchDeg'),height:series('height'),speed:series('speed')};
}
