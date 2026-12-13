/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export async function hashPasswordSha256(password: string, salt = 'wols-station-v1'): Promise<string> {
  const input = `${salt}:${password}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(input);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }
  // Deterministic fallback if SubtleCrypto is unavailable in non-secure context
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a_${(hash >>> 0).toString(16)}`;
}

export async function verifyUserPassword(
  enteredPassword: string,
  storedUser: { passwordHash?: string; password?: string }
): Promise<boolean> {
  if (storedUser.passwordHash) {
    const enteredHash = await hashPasswordSha256(enteredPassword);
    return enteredHash === storedUser.passwordHash;
  }
  if (typeof storedUser.password === 'string') {
    return enteredPassword === storedUser.password;
  }
  return false;
}
