import { describe, expect, it, vi, afterEach } from "vitest";
import {
  attestationVerificationPath,
  attestationVerificationUrl,
  isAttestationCode,
  officialPdfDownloadPath,
  OFFICIAL_PDF_PATH,
  VERIFICATION_PATH,
} from "@/lib/attestations/verification-url";
import {
  isOfficialPdfDownloadable,
  startOfficialPdfDownload,
} from "@/lib/attestations/client-download";

const CODE = "FSA-2026-M09-00001-abcde";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("lib/attestations/verification-url — cible unique du QR (#258)", () => {
  it("n'accepte que les codes d'attestation", () => {
    expect(isAttestationCode(CODE)).toBe(true);
    expect(isAttestationCode("../../etc/passwd")).toBe(false);
    expect(isAttestationCode("autre-code")).toBe(false);
    expect(isAttestationCode(null)).toBe(false);
  });

  it("encode le code en query string sur la route publique", () => {
    expect(attestationVerificationPath(CODE)).toBe(`${VERIFICATION_PATH}?code=${encodeURIComponent(CODE)}`);
    expect(officialPdfDownloadPath(CODE)).toBe(`${OFFICIAL_PDF_PATH}?code=${encodeURIComponent(CODE)}`);
  });

  it("refuse un code inexploitable plutôt que de produire une URL ambiguë", () => {
    expect(() => attestationVerificationPath("pas un code")).toThrow(/Code d'attestation invalide/);
    expect(() => officialPdfDownloadPath("FSA-2026/../../secret")).toThrow(/Code d'attestation invalide/);
  });

  it("grave une URL absolue pour le QR du PDF serveur", () => {
    expect(attestationVerificationUrl("https://fsa.example/", CODE)).toBe(
      `https://fsa.example${VERIFICATION_PATH}?code=${encodeURIComponent(CODE)}`,
    );
    expect(attestationVerificationUrl("https://fsa.example", CODE)).toBe(
      `https://fsa.example${VERIFICATION_PATH}?code=${encodeURIComponent(CODE)}`,
    );
  });

  it("refuse une base non absolue : le QR du document resterait inerte", () => {
    expect(() => attestationVerificationUrl("/relative", CODE)).toThrow(/URL absolue/);
    expect(() => attestationVerificationUrl("fsa.example", CODE)).toThrow(/URL absolue/);
  });
});

describe("lib/attestations/client-download — téléchargement navigateur", () => {
  it("n'autorise que les statuts publiables", () => {
    expect(isOfficialPdfDownloadable("VALIDATED")).toBe(true);
    expect(isOfficialPdfDownloadable("CLAIMED")).toBe(true);
    expect(isOfficialPdfDownloadable("PENDING")).toBe(false);
    expect(isOfficialPdfDownloadable("REJECTED")).toBe(false);
    expect(isOfficialPdfDownloadable(undefined)).toBe(false);
  });

  it("suit la redirection serveur dans un nouvel onglet (bucket privé, sans CORS)", () => {
    const click = vi.fn();
    const remove = vi.fn();
    const link = { href: "", target: "", rel: "", style: { display: "" }, click, remove };
    const append = vi.fn();
    vi.stubGlobal("document", { createElement: vi.fn().mockReturnValue(link), body: { appendChild: append } });

    expect(startOfficialPdfDownload(CODE)).toBe(true);
    expect(link.href).toBe(officialPdfDownloadPath(CODE));
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener noreferrer");
    expect(append).toHaveBeenCalledWith(link);
    expect(click).toHaveBeenCalledTimes(1);
    // Le lien temporaire est toujours retiré du DOM.
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("n'utilise plus window.open : avec `noopener` il renvoie toujours null (faux « pop-up bloqué »)", () => {
    const open = vi.fn().mockReturnValue(null);
    const click = vi.fn();
    const link = { href: "", target: "", rel: "", style: { display: "" }, click, remove: vi.fn() };
    vi.stubGlobal("window", { open });
    vi.stubGlobal("document", { createElement: vi.fn().mockReturnValue(link), body: { appendChild: vi.fn() } });

    expect(startOfficialPdfDownload(CODE)).toBe(true);
    expect(open).not.toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
  });

  it("refuse un code invalide sans toucher au DOM ni au réseau", () => {
    const createElement = vi.fn();
    vi.stubGlobal("document", { createElement, body: { appendChild: vi.fn() } });
    expect(startOfficialPdfDownload("nope")).toBe(false);
    expect(createElement).not.toHaveBeenCalled();
  });

  it("retire le lien même si le clic échoue", () => {
    const remove = vi.fn();
    const link = { href: "", target: "", rel: "", style: { display: "" }, click: vi.fn(() => { throw new Error("boom"); }), remove };
    vi.stubGlobal("document", { createElement: vi.fn().mockReturnValue(link), body: { appendChild: vi.fn() } });
    expect(() => startOfficialPdfDownload(CODE)).toThrow("boom");
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
