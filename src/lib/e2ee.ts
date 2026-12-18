const DB_NAME = "ulanganku_e2ee_v1";
const STORE_NAME = "keys";
const KDF_ITERATIONS = 310_000;

export type SerializableIdentity = {
  publicKeyJwk: JsonWebKey;
  signingPublicKeyJwk: JsonWebKey;
  ecdhPrivateJwk: JsonWebKey;
  ecdsaPrivateJwk: JsonWebKey;
  keyVersion: number;
};

export type LoadedIdentity = SerializableIdentity & {
  ecdhPrivateKey: CryptoKey;
  ecdsaPrivateKey: CryptoKey;
};

export type EncryptedBackupPayload = {
  encryptedPrivateBundle: string;
  kdfSalt: string;
  kdfIv: string;
  kdfIterations: number;
};

export type WrappedRoomKeyPayload = {
  wrappedRoomKey: string;
  iv: string;
  ephemeralPublicKeyJwk: JsonWebKey;
};

export type EncryptedChatEnvelope = {
  ciphertext: string;
  iv: string;
  aad: string;
  signature: string;
};

export type SignatureStatus = "verified" | "unverified" | "invalid";

export type DecryptedChatMessage = {
  text: string;
  replyToId: string | null;
  verified: boolean;
  signatureStatus: SignatureStatus;
};

const memoryIdentities = new Map<string, LoadedIdentity>();
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Browser tidak mendukung Web Crypto API (HTTPS diperlukan untuk E2EE).");
  }
  return subtle;
}

export function toBase64(bytes: Uint8Array | ArrayBuffer): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < arr.length; i += chunkSize) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function generateRecoveryCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  return chars.match(/.{1,4}/g)?.join("-") ?? chars;
}

async function importIdentityKeys(raw: SerializableIdentity): Promise<LoadedIdentity> {
  const subtle = getSubtle();
  const [ecdhPrivateKey, ecdsaPrivateKey] = await Promise.all([
    subtle.importKey("jwk", raw.ecdhPrivateJwk, { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]),
    subtle.importKey("jwk", raw.ecdsaPrivateJwk, { name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]),
  ]);
  return {
    ...raw,
    ecdhPrivateKey,
    ecdsaPrivateKey,
  };
}

export async function generateIdentityKeyPair(keyVersion = 1): Promise<LoadedIdentity> {
  const subtle = getSubtle();
  const [ecdhPair, ecdsaPair] = await Promise.all([
    subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]),
    subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]),
  ]);
  const [publicKeyJwk, ecdhPrivateJwk, signingPublicKeyJwk, ecdsaPrivateJwk] = await Promise.all([
    subtle.exportKey("jwk", ecdhPair.publicKey),
    subtle.exportKey("jwk", ecdhPair.privateKey),
    subtle.exportKey("jwk", ecdsaPair.publicKey),
    subtle.exportKey("jwk", ecdsaPair.privateKey),
  ]);
  return {
    publicKeyJwk,
    signingPublicKeyJwk,
    ecdhPrivateJwk,
    ecdsaPrivateJwk,
    keyVersion,
    ecdhPrivateKey: ecdhPair.privateKey,
    ecdsaPrivateKey: ecdsaPair.privateKey,
  };
}

async function deriveBackupAesKey(pin: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const subtle = getSubtle();
  const normalized = pin.trim();
  if (normalized.length < 6) {
    throw new Error("PIN pemulihan E2EE minimal 6 karakter.");
  }
  const baseKey = await subtle.importKey("raw", textEncoder.encode(normalized), "PBKDF2", false, ["deriveKey"]);
  return subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptPrivateBundleWithPin(
  identity: SerializableIdentity,
  pin: string,
): Promise<EncryptedBackupPayload> {
  const subtle = getSubtle();
  const salt = new Uint8Array(new ArrayBuffer(16));
  const iv = new Uint8Array(new ArrayBuffer(12));
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);
  const wrappingKey = await deriveBackupAesKey(pin, salt, KDF_ITERATIONS);
  const plaintext = textEncoder.encode(
    JSON.stringify({
      ecdhPrivateJwk: identity.ecdhPrivateJwk,
      ecdsaPrivateJwk: identity.ecdsaPrivateJwk,
    }),
  );
  const ciphertext = await subtle.encrypt({ name: "AES-GCM", iv }, wrappingKey, plaintext);
  return {
    encryptedPrivateBundle: toBase64(ciphertext),
    kdfSalt: toBase64(salt),
    kdfIv: toBase64(iv),
    kdfIterations: KDF_ITERATIONS,
  };
}

export async function decryptPrivateBundleWithPin(
  backup: EncryptedBackupPayload & {
    publicKeyJwk: JsonWebKey;
    signingPublicKeyJwk: JsonWebKey;
    keyVersion?: number;
  },
  pin: string,
): Promise<LoadedIdentity> {
  const subtle = getSubtle();
  const salt = fromBase64(backup.kdfSalt);
  const iv = fromBase64(backup.kdfIv);
  const wrappingKey = await deriveBackupAesKey(pin, salt, backup.kdfIterations || KDF_ITERATIONS);
  let decryptedBuf: ArrayBuffer;
  try {
    decryptedBuf = await subtle.decrypt(
      { name: "AES-GCM", iv },
      wrappingKey,
      fromBase64(backup.encryptedPrivateBundle),
    );
  } catch {
    throw new Error("PIN pemulihan salah atau tidak cocok dengan backup kunci Anda.");
  }
  const parsed = JSON.parse(textDecoder.decode(decryptedBuf)) as {
    ecdhPrivateJwk: JsonWebKey;
    ecdsaPrivateJwk: JsonWebKey;
  };
  return importIdentityKeys({
    publicKeyJwk: backup.publicKeyJwk,
    signingPublicKeyJwk: backup.signingPublicKeyJwk,
    ecdhPrivateJwk: parsed.ecdhPrivateJwk,
    ecdsaPrivateJwk: parsed.ecdsaPrivateJwk,
    keyVersion: backup.keyVersion ?? 1,
  });
}

/* --------------------- Penyimpanan Lokal (IndexedDB) --------------------- */

function openKeyDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveLocalIdentity(userId: string, identity: LoadedIdentity): Promise<void> {
  memoryIdentities.set(userId, identity);
  const db = await openKeyDb();
  if (!db) return;
  const serializable: SerializableIdentity = {
    publicKeyJwk: identity.publicKeyJwk,
    signingPublicKeyJwk: identity.signingPublicKeyJwk,
    ecdhPrivateJwk: identity.ecdhPrivateJwk,
    ecdsaPrivateJwk: identity.ecdsaPrivateJwk,
    keyVersion: identity.keyVersion,
  };
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(serializable, userId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  db.close();
}

export async function loadLocalIdentity(userId: string): Promise<LoadedIdentity | null> {
  const cached = memoryIdentities.get(userId);
  if (cached) return cached;
  const db = await openKeyDb();
  if (!db) return null;
  const raw = await new Promise<SerializableIdentity | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(userId);
      req.onsuccess = () => resolve((req.result as SerializableIdentity | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  db.close();
  if (!raw || !raw.ecdhPrivateJwk || !raw.ecdsaPrivateJwk) return null;
  try {
    const loaded = await importIdentityKeys(raw);
    memoryIdentities.set(userId, loaded);
    return loaded;
  } catch {
    return null;
  }
}

export async function wipeLocalIdentity(userId: string): Promise<void> {
  memoryIdentities.delete(userId);
  const db = await openKeyDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(userId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  db.close();
}

export function clearMemoryKeys(): void {
  memoryIdentities.clear();
}

/* --------------------- Room Key & Enkripsi Pesan E2EE --------------------- */

export async function generateRoomKey(): Promise<CryptoKey> {
  const subtle = getSubtle();
  return subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
}

function sanitizePublicEcJwk(jwk: JsonWebKey): JsonWebKey {
  return {
    kty: jwk.kty || "EC",
    crv: jwk.crv || "P-256",
    x: jwk.x,
    y: jwk.y,
    ext: true,
  };
}

async function deriveKeyWrapAesKey(
  ecdhPrivateKey: CryptoKey,
  peerPublicJwk: JsonWebKey,
  conversationId: string,
  keyVersion: number,
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const peerPublicKey = await subtle.importKey(
    "jwk",
    sanitizePublicEcJwk(peerPublicJwk),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const sharedBits = await subtle.deriveBits({ name: "ECDH", public: peerPublicKey }, ecdhPrivateKey, 256);
  const hkdfKey = await subtle.importKey("raw", sharedBits, "HKDF", false, ["deriveKey"]);
  const salt = new Uint8Array(new ArrayBuffer(16));
  const info = textEncoder.encode(`ulanganku-e2ee-room-key-v1:${conversationId}:${keyVersion}`);
  return subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt, info },
    hkdfKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function wrapRoomKeyForRecipient(
  roomKey: CryptoKey,
  recipientEcdhPublicJwk: JsonWebKey,
  conversationId: string,
  keyVersion: number,
): Promise<WrappedRoomKeyPayload> {
  const subtle = getSubtle();
  const ephemeral = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const wrapAesKey = await deriveKeyWrapAesKey(
    ephemeral.privateKey,
    recipientEcdhPublicJwk,
    conversationId,
    keyVersion,
  );
  const rawRoomKey = await subtle.exportKey("raw", roomKey);
  const iv = new Uint8Array(new ArrayBuffer(12));
  globalThis.crypto.getRandomValues(iv);
  const wrappedBuf = await subtle.encrypt({ name: "AES-GCM", iv }, wrapAesKey, rawRoomKey);
  const ephemeralPublicKeyJwk = await subtle.exportKey("jwk", ephemeral.publicKey);
  return {
    wrappedRoomKey: toBase64(wrappedBuf),
    iv: toBase64(iv),
    ephemeralPublicKeyJwk,
  };
}

export async function unwrapRoomKey(
  myEcdhPrivateKey: CryptoKey,
  wrapped: WrappedRoomKeyPayload,
  conversationId: string,
  keyVersion: number,
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const wrapAesKey = await deriveKeyWrapAesKey(
    myEcdhPrivateKey,
    wrapped.ephemeralPublicKeyJwk,
    conversationId,
    keyVersion,
  );
  const rawRoomKey = await subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(wrapped.iv) },
    wrapAesKey,
    fromBase64(wrapped.wrappedRoomKey),
  );
  return subtle.importKey("raw", rawRoomKey, { name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
}

export async function encryptChatMessage(
  roomKey: CryptoKey,
  myEcdsaPrivateKey: CryptoKey,
  conversationId: string,
  keyVersion: number,
  senderEmail: string,
  payload: { text: string; replyToId?: string | null },
): Promise<EncryptedChatEnvelope> {
  const subtle = getSubtle();
  const aad = `${conversationId}|${keyVersion}|${senderEmail.trim().toLowerCase()}`;
  const iv = new Uint8Array(new ArrayBuffer(12));
  globalThis.crypto.getRandomValues(iv);
  const bodyBytes = textEncoder.encode(
    JSON.stringify({
      v: 1,
      text: payload.text,
      replyToId: payload.replyToId ?? null,
    }),
  );
  const cipherBuf = await subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: textEncoder.encode(aad) },
    roomKey,
    bodyBytes,
  );
  const ciphertextB64 = toBase64(cipherBuf);
  const ivB64 = toBase64(iv);
  const sigInput = textEncoder.encode(`${aad}|${ivB64}|${ciphertextB64}`);
  const sigBuf = await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, myEcdsaPrivateKey, sigInput);
  return {
    ciphertext: ciphertextB64,
    iv: ivB64,
    aad,
    signature: toBase64(sigBuf),
  };
}

export async function decryptChatMessage(
  roomKey: CryptoKey,
  senderEcdsaPublicJwk: JsonWebKey | null,
  envelope: {
    conversationId: string;
    keyVersion: number;
    senderEmail: string;
    ciphertext: string;
    iv: string;
    aad: string;
    signature: string;
  },
): Promise<DecryptedChatMessage> {
  const subtle = getSubtle();
  const expectedAad = `${envelope.conversationId}|${envelope.keyVersion}|${envelope.senderEmail.trim().toLowerCase()}`;
  if (envelope.aad !== expectedAad) {
    throw new Error("Header otentikasi pesan tidak cocok.");
  }

  let signatureStatus: SignatureStatus = "unverified";
  if (senderEcdsaPublicJwk) {
    if (!envelope.signature) {
      signatureStatus = "invalid";
    } else {
      try {
        const verifyKey = await subtle.importKey(
          "jwk",
          sanitizePublicEcJwk(senderEcdsaPublicJwk),
          { name: "ECDSA", namedCurve: "P-256" },
          false,
          ["verify"],
        );
        const sigInput = textEncoder.encode(`${envelope.aad}|${envelope.iv}|${envelope.ciphertext}`);
        const ok = await subtle.verify(
          { name: "ECDSA", hash: "SHA-256" },
          verifyKey,
          fromBase64(envelope.signature),
          sigInput,
        );
        signatureStatus = ok ? "verified" : "invalid";
      } catch {
        signatureStatus = "invalid";
      }
    }
  }

  const plainBuf = await subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(envelope.iv), additionalData: textEncoder.encode(envelope.aad) },
    roomKey,
    fromBase64(envelope.ciphertext),
  );
  const parsed = JSON.parse(textDecoder.decode(plainBuf)) as { text?: string; replyToId?: string | null };
  return {
    text: String(parsed.text ?? ""),
    replyToId: parsed.replyToId ? String(parsed.replyToId) : null,
    verified: signatureStatus === "verified",
    signatureStatus,
  };
}

export async function computeSafetyNumber(jwkA: JsonWebKey, jwkB: JsonWebKey): Promise<string> {
  const subtle = getSubtle();
  const norm = (jwk: JsonWebKey) => `${jwk.x ?? ""}.${jwk.y ?? ""}`;
  const pair = [norm(jwkA), norm(jwkB)].sort();
  const digest = await subtle.digest("SHA-256", textEncoder.encode(`ulanganku-safety:${pair[0]}|${pair[1]}`));
  const bytes = new Uint8Array(digest);
  const groups: string[] = [];
  for (let i = 0; i < 6; i++) {
    const num = ((bytes[i * 2] << 8) | bytes[i * 2 + 1]) % 100_000;
    groups.push(String(num).padStart(5, "0"));
  }
  return groups.join(" ");
}
