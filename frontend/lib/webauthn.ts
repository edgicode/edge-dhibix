// WebAuthn Passkey Registration & Verification Helper

export interface StoredPasskey {
  id: string;
  rawId: string;
  name: string;
  createdAt: string;
  algorithm: string;
  username: string;
}

const STORAGE_KEY = "server_admin_passkeys";

function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function base64UrlToBuffer(base64url: string): ArrayBuffer {
  let base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4) {
    base64 += "=";
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    window.PublicKeyCredential !== undefined &&
    typeof navigator !== "undefined" &&
    navigator.credentials !== undefined
  );
}

export async function isPlatformAuthenticatorAvailable(): Promise<boolean> {
  if (!isWebAuthnSupported()) return false;
  try {
    if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === "function") {
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
  } catch {
    // Ignore errors
  }
  return true;
}

export function getStoredPasskeys(): StoredPasskey[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/** Returns true strictly if the specified username has at least one passkey registered on this device. */
export function hasPasskey(username?: string): boolean {
  if (!username || !username.trim()) return false;
  const userKeys = getPasskeysForUser(username);
  return userKeys.length > 0;
}

/** Returns all passkeys registered strictly for the specified username. */
export function getPasskeysForUser(username?: string): StoredPasskey[] {
  const keys = getStoredPasskeys();
  if (!username || !username.trim()) return [];
  const clean = username.trim().toLowerCase();
  return keys.filter(
    (k) => k.username && k.username.trim().toLowerCase() === clean
  );
}

export function savePasskey(passkey: StoredPasskey): StoredPasskey[] {
  const current = getStoredPasskeys();
  const updated = [passkey, ...current.filter((p) => p.id !== passkey.id)];
  if (typeof window !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  }
  return updated;
}

export function removePasskey(id: string): StoredPasskey[] {
  const current = getStoredPasskeys();
  const updated = current.filter((p) => p.id !== id);
  if (typeof window !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  }
  return updated;
}

export async function registerPasskey(options: {
  username: string;
  displayName: string;
  passkeyName: string;
}): Promise<StoredPasskey> {
  if (!isWebAuthnSupported()) {
    throw new Error("WebAuthn passkeys are not supported by this browser.");
  }

  const cleanUsername = options.username.trim().toLowerCase();
  const challenge = new Uint8Array(32);
  window.crypto.getRandomValues(challenge);

  const userId = new TextEncoder().encode(cleanUsername || "admin");
  const hostname = window.location.hostname;
  const isLocalOrIp = hostname === "localhost" || /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname);

  const creationOptions: PublicKeyCredentialCreationOptions = {
    challenge,
    rp: {
      name: "Edgicode Server Admin",
      id: isLocalOrIp ? undefined : hostname,
    },
    user: {
      id: userId,
      name: cleanUsername,
      displayName: options.displayName || cleanUsername,
    },
    pubKeyCredParams: [
      { alg: -7, type: "public-key" }, // ES256 (standard WebAuthn)
      { alg: -257, type: "public-key" }, // RS256
    ],
    authenticatorSelection: {
      residentKey: "preferred",
      requireResidentKey: false,
      userVerification: "preferred",
    },
    timeout: 60000,
    attestation: "none",
  };

  const credential = (await navigator.credentials.create({
    publicKey: creationOptions,
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error("Passkey creation was cancelled or returned empty credentials.");
  }

  const stored: StoredPasskey = {
    id: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    name: options.passkeyName.trim() || "Passkey",
    username: cleanUsername,
    createdAt: new Date().toISOString(),
    algorithm: "ES256 (ECDSA P-256)",
  };

  savePasskey(stored);
  return stored;
}

export async function verifyPasskey(passkeyId?: string, username?: string): Promise<boolean> {
  if (!isWebAuthnSupported()) {
    throw new Error("WebAuthn is not supported in this environment.");
  }

  const challenge = new Uint8Array(32);
  window.crypto.getRandomValues(challenge);

  const hostname = window.location.hostname;
  const isLocalOrIp = hostname === "localhost" || /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname);

  let allowCredentials: PublicKeyCredentialDescriptor[] | undefined = undefined;

  if (passkeyId) {
    allowCredentials = [
      {
        id: base64UrlToBuffer(passkeyId),
        type: "public-key" as const,
      },
    ];
  } else if (username && username.trim()) {
    const userKeys = getPasskeysForUser(username);
    if (userKeys.length === 0) {
      return false;
    }
    allowCredentials = userKeys.map((p) => ({
      id: base64UrlToBuffer(p.rawId || p.id),
      type: "public-key" as const,
    }));
  } else {
    const stored = getStoredPasskeys();
    if (stored.length > 0) {
      allowCredentials = stored.map((p) => ({
        id: base64UrlToBuffer(p.rawId || p.id),
        type: "public-key" as const,
      }));
    }
  }

  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge,
      rpId: isLocalOrIp ? undefined : hostname,
      allowCredentials,
      userVerification: "preferred",
      timeout: 60000,
    },
  });

  return assertion !== null;
}
