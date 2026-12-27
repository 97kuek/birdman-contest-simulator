import { drawCourseWind, windNumber } from '../domain/glide-rings.js';

// Draw once per visit to the hangar. Switching aircraft and retrying
// preserve the same wind field so the player can compare flights.
export const skies = Object.freeze(['day','sunset','rain','dawn','night']);
export function drawSky(previous, random = Math.random) {
  const choices = skies.filter(sky => sky !== previous);
  return choices[Math.floor(random() * choices.length)];
}

// Selecting a plane and opening a ranking must never reroll the course.
// A local match has its own wind and shares it between pilots.
export function courseForecast(random = Math.random) {
  let weather, solo, previousMatch, shared;
  function forecast(mode, refresh=false) {
    if (refresh || mode!==weather) {
      weather=mode;
      solo=drawCourseWind(mode,solo,random);
    }
    return windNumber(mode,solo);
  }
  function wind(mode,match) {
    if (!match) {
      forecast(mode);
      return solo;
    }
    if (match!==previousMatch) {
      previousMatch=match;
      shared=drawCourseWind(mode,shared,random);
    }
    return shared;
  }
  return {forecast,wind};
}
