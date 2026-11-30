import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { Provider } from "../providers/provider-schema";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const MAX_KEY_VERSION = 32_767;

export type EncryptedProviderKey = {
  encrypted_key: string;
  iv: string;
  key_version: number;
};

function getCurrentVersion() {
  const rawVersion = process.env.KEY_ENCRYPTION_CURRENT_VERSION ?? "1";
  const version = Number(rawVersion);
  if (!Number.isInteger(version) || version < 1 || version > MAX_KEY_VERSION) {
    throw new Error(
      "KEY_ENCRYPTION_CURRENT_VERSION must be a positive integer.",
    );
  }
  return version;
}

function getEncryptionKey(version: number) {
  const encoded =
    process.env[`KEY_ENCRYPTION_SECRET_V${version}`] ??
    (version === 1 ? process.env.KEY_ENCRYPTION_SECRET : undefined);
  if (!encoded) {
    throw new Error(
      `No encryption secret is configured for key version ${version}.`,
    );
  }

  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32 || key.toString("base64") !== encoded) {
    throw new Error(
      `The encryption secret for key version ${version} must be 32 bytes in base64.`,
    );
  }
  return key;
}

function additionalData(userId: string, provider: Provider, version: number) {
  return Buffer.from(
    `crystal:provider-key:${userId}:${provider}:v${version}`,
    "utf8",
  );
}

export function encryptProviderKey(
  plaintext: string,
  binding: { userId: string; provider: Provider },
): EncryptedProviderKey {
  const version = getCurrentVersion();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, getEncryptionKey(version), iv);
  cipher.setAAD(additionalData(binding.userId, binding.provider, version));

  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]);

  return {
    // AES-GCM's 16-byte authentication tag is appended to the ciphertext.
    encrypted_key: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    key_version: version,
  };
}

function decodeBase64(value: string) {
  const decoded = Buffer.from(value, "base64");
  if (!value || decoded.toString("base64") !== value) {
    throw new Error("Invalid encrypted provider key data.");
  }
  return decoded;
}

export function decryptProviderKey(
  encrypted: EncryptedProviderKey,
  binding: { userId: string; provider: Provider },
) {
  const key = getEncryptionKey(encrypted.key_version);
  const iv = decodeBase64(encrypted.iv);
  const ciphertextAndTag = decodeBase64(encrypted.encrypted_key);

  if (iv.length !== IV_LENGTH || ciphertextAndTag.length < TAG_LENGTH) {
    throw new Error("Invalid encrypted provider key data.");
  }

  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAAD(
    additionalData(binding.userId, binding.provider, encrypted.key_version),
  );
  decipher.setAuthTag(ciphertextAndTag.subarray(-TAG_LENGTH));

  try {
    return Buffer.concat([
      decipher.update(ciphertextAndTag.subarray(0, -TAG_LENGTH)),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new Error("Provider key could not be decrypted.");
  }
}
