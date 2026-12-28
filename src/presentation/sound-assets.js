// The same names drive the production package and each mixer. Rain stays
// on demand and the menu theme is independent of the effects switch.
// The last 1.506 s overlap the opening. Skip that overlap only on repeat.
export const themeTrack = { name: 'wii-croquet', loopStart: 1.506 };
export const menuEffects = [
  'roll-call','coach','count','go','team','departure',
  'launch','plip','swish','near-miss','switch','confirm','praise','finish',
  'wind-pass','cheer',
];
export const flightEffects = ['shore','deck-run','splash','outboard','creak'];
export const soundFiles = [...menuEffects,...flightEffects,'rain',themeTrack.name,
  'wii-curling','wii-volleyball','wii-snorkeling'];

// Share concurrent requests within one audio context. Failed assets remain
// retryable and a missing sound never interrupts a flight.
export function soundBank(context, ready, request=fetch) {
  const tracks=new Map();
  return name=>{
    if(!tracks.has(name)){
      const task=request('./sound/'+name+'.mp3').then(response=>{
        if(!response.ok)throw new Error(response.statusText);
        return response.arrayBuffer();
      }).then(bytes=>context.decodeAudioData(bytes)).then(buffer=>{
        ready?.(name,buffer);
        return buffer;
      }).catch(()=>{tracks.delete(name);});
      tracks.set(name,task);
    }
    return tracks.get(name);
  };
}
