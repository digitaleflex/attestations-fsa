import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { FsaCodeCard } from "@/components/candidate/FsaCodeCard";

const handlers = { onToggle: vi.fn(), onCopy: vi.fn() };

const html = (props: Partial<React.ComponentProps<typeof FsaCodeCard>> = {}) =>
  renderToStaticMarkup(
    React.createElement(FsaCodeCard, {
      hasFsaCode: true,
      masked: "•••••12345",
      emailVerified: true,
      revealed: null,
      revealing: false,
      copied: false,
      ...handlers,
      ...props,
    }),
  );

describe("bloc Mon code FSA (#492)", () => {
  it("affiche le masque sans exposer le code complet", () => {
    const out = html();
    expect(out).toContain("Mon code FSA");
    expect(out).toContain("•••••12345");
    expect(out).toContain("Afficher");
    expect(out).toContain("Copier");
    expect(out).not.toContain("FSA-");
  });

  it("révèle le code en clair avec confirmation de copie", () => {
    const out = html({ revealed: "FSA-2026-M12-00123-ABCde", copied: true });
    expect(out).toContain("FSA-2026-M12-00123-ABCde");
    expect(out).toContain("Masquer");
    expect(out).toContain("Copié");
  });

  it("signale l'absence de code avec la vérification e-mail comme prochaine étape", () => {
    const out = html({ hasFsaCode: false, masked: null, emailVerified: false });
    expect(out).toContain("Code FSA non attribué");
    expect(out).toContain("Vérifiez votre adresse e-mail");
    expect(out).toContain("Gérer mon e-mail");
    expect(out).not.toContain("Disponible");
  });

  it("signale une attribution en cours quand l'e-mail est vérifié sans code", () => {
    const out = html({ hasFsaCode: false, masked: null, emailVerified: true });
    expect(out).toContain("Code FSA non attribué");
    expect(out).toContain("attribution est en cours");
    expect(out).toContain("Contacter le support");
  });

  it("expose des cibles nommées pour Afficher et Copier", () => {
    const out = html();
    expect(out).toContain('aria-label="Afficher le code FSA"');
    expect(out).toContain('aria-label="Copier mon code FSA"');
  });
});
