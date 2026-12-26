export const AIR_DENSITY = 1.225; // kg/m³, dry reference at 15 °C
export const REFERENCE_CELSIUS = 15;

// A repeatable near-surface scenario shared by the pilot and airframe.
// The weather cards are not live observations. RH is a fraction, pressure is Pa.
export function scenarioClimate(weather, seed = 0) {
  const variation = Math.sin(seed * 1.73);
  if (weather.startsWith('day-')) return { celsius: 30 + 2 * variation, humidity: .67 + .06 * variation };
  if (weather.startsWith('rain-')) return { celsius: 25 + 1.5 * variation, humidity: .92 + .035 * variation };
  if (weather.startsWith('sunset-')) return { celsius: 27 + 1.7 * variation, humidity: .73 + .04 * variation };
  if (weather.startsWith('dawn-')) return { celsius: 22 + 1.4 * variation, humidity: .87 + .04 * variation };
  if (weather.startsWith('night-')) return { celsius: 23 + 2 * variation, humidity: .78 + .06 * variation };
  return { celsius: 20, humidity: .5 };
}

// Dry ideal-gas approximation, m/s.
export function soundSpeed(celsius) {
  return Math.sqrt(1.4 * 287.05 * (273.15 + celsius));
}

// Bolton saturation pressure over liquid water and the two ideal-gas partial densities.
export function moistAirDensity({ celsius, humidity, pressurePa = 101325 }) {
  if (!Number.isFinite(celsius) || celsius < -30 || celsius > 50 ||
      !(humidity >= 0 && humidity <= 1) || !Number.isFinite(humidity) || !Number.isFinite(pressurePa))
    throw new RangeError('Invalid near-surface atmosphere');
  const vapour = humidity * 611.2 * Math.exp(17.67 * celsius / (celsius + 243.5));
  if (pressurePa <= vapour) throw new RangeError('Dry-air pressure must be positive');
  return ((pressurePa - vapour) / 287.05 + vapour / 461.5) / (celsius + 273.15);
}

// Keep design-point and log-reconstruction trials at their documented densities.
export function flightDensity(weather, seed, referenceDensity) {
  return /^(day|night|rain|sunset|dawn)-/.test(weather)
    ? moistAirDensity(scenarioClimate(weather, seed)) : referenceDensity;
}

// Sutherland's law for dynamic viscosity of dry air, Pa s.
export function airViscosity(celsius) {
  const kelvin = celsius + 273.15;
  return 1.458e-6 * kelvin ** 1.5 / (kelvin + 110.4);
}
