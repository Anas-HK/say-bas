/**
 * The air above the liquid in a cup behaves like a tube closed at one end (the liquid surface)
 * and open at the other (the rim). Its lowest resonance is a quarter wavelength:
 *
 *   f = c / (4 * (L + e))
 *
 * L is the air gap from the liquid to the rim, c the speed of sound, and e the open-end
 * correction, about 0.6 times the cup radius. As the cup fills, L shrinks and the pitch rises,
 * fastest near the rim. Pouring noise excites this resonance, which is what Say Bas follows.
 *
 * Reference for the idea that the pitch of pouring encodes the air-column length:
 * Bagad, Tapaswi, Snoek, Zisserman, "The Sound of Water: Inferring Physical Properties from
 * Pouring Liquids", ICASSP 2025. No code from that work is used here.
 */

export const SPEED_OF_SOUND_20C = 343;
export const END_CORRECTION_FACTOR = 0.6;

export function speedOfSound(tempC: number): number {
  return 331.3 + 0.606 * tempC;
}

/** Effective acoustic length (L + e) in metres for a resonance frequency. */
export function effectiveLength(hz: number, c = SPEED_OF_SOUND_20C): number {
  return c / (4 * hz);
}

/** Resonance frequency in Hz for an air gap and cup radius, both in metres. */
export function resonanceHz(gapM: number, radiusM: number, c = SPEED_OF_SOUND_20C): number {
  return c / (4 * (gapM + END_CORRECTION_FACTOR * radiusM));
}

/** Air gap in metres implied by a resonance frequency for a cup of the given radius. */
export function gapFromHz(hz: number, radiusM: number, c = SPEED_OF_SOUND_20C): number {
  return effectiveLength(hz, c) - END_CORRECTION_FACTOR * radiusM;
}

/**
 * Default stop pitch when a cup has not been taught: about 2 cm below the rim of a typical
 * 8 cm wide mug (radius 4 cm gives f = 343 / (4 * (0.02 + 0.024)) = 1949 Hz). We use a lower,
 * more cautious value so narrow glasses also stop with room to spare.
 */
export const DEFAULT_TARGET_HZ = 1850;
