// Draw once per visit to the hangar. Switching aircraft and retrying
// preserve the same wind field so the player can compare flights.
export const skies = Object.freeze(['day','sunset','rain','dawn','night']);
export function drawSky(previous, random = Math.random) {
  const choices = skies.filter(sky => sky !== previous);
  return choices[Math.floor(random() * choices.length)];
}
