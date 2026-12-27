// Same peripheral flash at a scoring line or a clean ring passage.
export function coursePulse() {
  const streaks=document.createElement('div');
  streaks.className='course-pulse';
  streaks.setAttribute('aria-hidden','true');
  document.getElementById('viewer').append(streaks);
  const motion=matchMedia('(prefers-reduced-motion: no-preference)');
  return {
    stage(stage) {streaks.hidden=!['flight','finish','landing'].includes(stage);},
    play(label,finish) {
      if (!motion.matches) return;
      label.animate([{transform:'scale(1.15)',color:'#ffcc45'}, {transform:'scale(1)'}], {duration:360});
      streaks.animate([{opacity:0,scale:.68},{opacity:.88,offset:.18},{opacity:0,scale:1.25}],
        {duration:finish ? 780 : 430,easing:'ease-out'});
    },
  };
}
