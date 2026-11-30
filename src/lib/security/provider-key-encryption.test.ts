import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  decryptProviderKey,
  encryptProviderKey,
} from "./provider-key-encryption";

const v1Secret = Buffer.alloc(32, 17).toString("base64");
const v2Secret = Buffer.alloc(32, 29).toString("base64");
const binding = { userId: "user-1", provider: "openai" as const };

beforeEach(() => {
  vi.stubEnv("KEY_ENCRYPTION_SECRET", v1Secret);
  vi.stubEnv("KEY_ENCRYPTION_CURRENT_VERSION", "1");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("provider-key encryption", () => {
  it("round-trips a key and stores no plaintext", () => {
    const plaintext = "sk-test-secret-value-1234567890";
    const encrypted = encryptProviderKey(plaintext, binding);

    expect(encrypted.key_version).toBe(1);
    expect(encrypted.encrypted_key).not.toContain(plaintext);
    expect(encrypted.iv).not.toContain(plaintext);
    expect(decryptProviderKey(encrypted, binding)).toBe(plaintext);
  });

  it("uses a fresh IV for each key encryption", () => {
    const first = encryptProviderKey("sk-test-reused", binding);
    const second = encryptProviderKey("sk-test-reused", binding);

    expect(first.iv).not.toBe(second.iv);
    expect(first.encrypted_key).not.toBe(second.encrypted_key);
  });

  it("rejects modified ciphertext", () => {
    const encrypted = encryptProviderKey("sk-test-tamper-check", binding);
    const bytes = Buffer.from(encrypted.encrypted_key, "base64");
    bytes[0] ^= 0xff;

    expect(() =>
      decryptProviderKey(
        { ...encrypted, encrypted_key: bytes.toString("base64") },
        binding,
      ),
    ).toThrow("Provider key could not be decrypted.");
  });

  it("binds the ciphertext to its user and provider", () => {
    const encrypted = encryptProviderKey("sk-test-bound", binding);

    expect(() =>
      decryptProviderKey(encrypted, { ...binding, userId: "user-2" }),
    ).toThrow("Provider key could not be decrypted.");
    expect(() =>
      decryptProviderKey(encrypted, { ...binding, provider: "google" }),
    ).toThrow("Provider key could not be decrypted.");
  });

  it("decrypts old versions while encrypting with the current version", () => {
    const oldKey = encryptProviderKey("sk-test-old", binding);
    vi.stubEnv("KEY_ENCRYPTION_SECRET_V2", v2Secret);
    vi.stubEnv("KEY_ENCRYPTION_CURRENT_VERSION", "2");
    const newKey = encryptProviderKey("sk-test-new", binding);

    expect(newKey.key_version).toBe(2);
    expect(decryptProviderKey(oldKey, binding)).toBe("sk-test-old");
    expect(decryptProviderKey(newKey, binding)).toBe("sk-test-new");
  });

  it("rejects missing or invalid encryption configuration", () => {
    vi.stubEnv("KEY_ENCRYPTION_SECRET", "");
    expect(() => encryptProviderKey("sk-test", binding)).toThrow(
      /No encryption secret/,
    );

    vi.stubEnv("KEY_ENCRYPTION_SECRET", v1Secret);
    vi.stubEnv("KEY_ENCRYPTION_CURRENT_VERSION", "0");
    expect(() => encryptProviderKey("sk-test", binding)).toThrow(
      /positive integer/,
    );
  });
});
