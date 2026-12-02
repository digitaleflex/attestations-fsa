import { describe, it, expect } from "vitest";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { LocalStorageDriver } from "./local-driver";

describe("driver local : lecture binaire", () => {
  it("relit les octets écrits (roundtrip)", async () => {
    const root = mkdtempSync(join(tmpdir(), "fsa-storage-"));
    try {
      const driver = new LocalStorageDriver({ rootDir: root });
      await driver.put("temporary/doc.pdf", Buffer.from("%PDF-1.4 test"));
      const content = await driver.get("temporary/doc.pdf");
      expect(content.toString()).toBe("%PDF-1.4 test");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("confine la lecture à la racine", async () => {
    const root = mkdtempSync(join(tmpdir(), "fsa-storage-"));
    try {
      const driver = new LocalStorageDriver({ rootDir: root });
      await expect(driver.get("../hors-racine.pdf")).rejects.toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
