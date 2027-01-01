/**
 * Reference: https://github.com/cprosche/mulberry32
 * This is needed because, this will create just one PRNG number
 * Which will be fed into the different Noise Functions to give us the right Noise
 * and adding everything will give us the terrain.
 * @param seed
 * @returns
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Hashes a 2D coordinate to a pseudo-random number.
 * @param seed The seed for the hash.
 * @param x The x-coordinate.
 * @param z The z-coordinate.
 * @returns A pseudo-random number between 0 and 1.
 */
export function hash2D(seed: number, x: number, z: number): number {
  let h = (seed ^ Math.imul(x, 374761393) ^ Math.imul(z, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
