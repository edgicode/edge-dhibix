// WebAuthn Passkey Registration & Verification Helper

export interface StoredPasskey {
  id: string;
  rawId: string;
  name: string;
  createdAt: string;
  algorithm: string;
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

export function savePasskey(passkey: StoredPasskey): StoredPasskey[] {
  const current = getStoredPasskeys();
  const updated = [passkey, ...current.filter((p) => p.id !== passkey.id)];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  return updated;
}

export function removePasskey(id: string): StoredPasskey[] {
  const current = getStoredPasskeys();
  const updated = current.filter((p) => p.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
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

  const challenge = new Uint8Array(32);
  window.crypto.getRandomValues(challenge);

  const userId = new TextEncoder().encode(options.username || "admin");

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
      name: options.username,
      displayName: options.displayName || options.username,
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
    createdAt: new Date().toISOString(),
    algorithm: "ES256 (ECDSA P-256)",
  };

  savePasskey(stored);
  return stored;
}

export async function verifyPasskey(passkeyId?: string): Promise<boolean> {
  if (!isWebAuthnSupported()) {
    throw new Error("WebAuthn is not supported in this environment.");
  }

  const challenge = new Uint8Array(32);
  window.crypto.getRandomValues(challenge);

  const hostname = window.location.hostname;
  const isLocalOrIp = hostname === "localhost" || /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname);

  const allowCredentials = passkeyId
    ? [
        {
          id: base64UrlToBuffer(passkeyId),
          type: "public-key" as const,
        },
      ]
    : undefined;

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
