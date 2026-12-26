import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

export const sha256Hex = (text: string) => bytesToHex(sha256(utf8ToBytes(text)));
/** Seed commitment: published when a match opens, seed+salt revealed once submissions are locked. */
export const commitSeed = (seed: string, salt: string) => sha256Hex(`${seed}:${salt}`);
