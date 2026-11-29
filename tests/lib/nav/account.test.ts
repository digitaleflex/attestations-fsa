import { describe, it, expect } from "vitest";
import {
  accountLinks,
  initialsOf,
  isAdminRole,
  parseHint,
  resolveNavAuthStatus,
  serializeHint,
} from "@/lib/nav/account";

describe("isAdminRole", () => {
  it("reconnaît admin quelle que soit la casse", () => {
    expect(isAdminRole("admin")).toBe(true);
    expect(isAdminRole(" Admin ")).toBe(true);
  });
  it("refuse tout le reste", () => {
    for (const v of ["user", "", null, undefined, 1, {}]) expect(isAdminRole(v)).toBe(false);
  });
});

describe("initialsOf", () => {
  it("prend la première lettre du premier et du dernier mot", () => {
    expect(initialsOf("Alice Marie Dupont")).toBe("AD");
    expect(initialsOf("  jean   claude ")).toBe("JC");
  });
  it("un seul mot : deux lettres", () => {
    expect(initialsOf("Alice")).toBe("AL");
  });
  it("gère les caractères accentués et astraux sans les couper", () => {
    expect(initialsOf("Élodie Ça")).toBe("ÉÇ");
    expect(initialsOf("😀 Bob")).toBe("😀B");
  });
  it("repli sur l'e-mail puis sur ?", () => {
    expect(initialsOf("", "zoe@example.com")).toBe("Z");
    expect(initialsOf(null, null)).toBe("?");
    expect(initialsOf("   ", "   ")).toBe("?");
  });
});

describe("accountLinks", () => {
  it("administrateur : administration et profil admin, aucun lien candidat", () => {
    const links = accountLinks("admin", true);
    expect(links.map((l) => l.href)).toEqual(["/admin/dashboard", "/admin/profile"]);
  });
  it("candidat vérifié : son espace", () => {
    expect(accountLinks("user", true).map((l) => l.key)).toEqual(["space", "exams", "attestations", "profile"]);
  });
  it("candidat non vérifié : le rappel de confirmation passe en tête", () => {
    const links = accountLinks("user", false);
    expect(links[0]).toMatchObject({ key: "verify-email", href: "/dashboard" });
    expect(links).toHaveLength(5);
  });
  it("un administrateur non vérifié n'a pas de rappel candidat", () => {
    expect(accountLinks("admin", false).some((l) => l.key === "verify-email")).toBe(false);
  });
  it("tous les liens sont des chemins internes", () => {
    for (const role of ["admin", "user"]) {
      for (const l of accountLinks(role, false)) expect(l.href).toMatch(/^\/[a-z]/);
    }
  });
});

describe("mémoire de session", () => {
  it("aller-retour", () => {
    const hint = { state: "in" as const, admin: true, initials: "AD" };
    expect(parseHint(serializeHint(hint))).toEqual(hint);
  });
  it("ne garde ni nom ni e-mail complets", () => {
    const raw = serializeHint({ state: "in", admin: false, initials: "AD" });
    expect(Object.keys(JSON.parse(raw)).sort()).toEqual(["admin", "initials", "state", "v"]);
  });
  it("rejette tout contenu invalide ou falsifié sans lever", () => {
    for (const raw of [null, undefined, "", "pas du json", "{}", '{"v":2,"state":"in"}', '{"v":1,"state":"admin"}', "[]"]) {
      expect(parseHint(raw as string)).toBeNull();
    }
  });
  it("borne les initiales à 2 caractères et ignore un admin non booléen", () => {
    expect(parseHint('{"v":1,"state":"in","admin":"true","initials":"ABCDEF"}')).toEqual({
      state: "in", admin: false, initials: "AB",
    });
  });
});

describe("resolveNavAuthStatus", () => {
  const out = { state: "out" as const, admin: false, initials: "?" };
  const inn = { state: "in" as const, admin: false, initials: "AB" };
  it("session valide → in, quoi que dise la mémoire", () => {
    expect(resolveNavAuthStatus({ hasSession: true, isPending: false, hint: out })).toBe("in");
    expect(resolveNavAuthStatus({ hasSession: true, isPending: true, hint: null })).toBe("in");
  });
  it("lecture terminée sans session → out, même si la mémoire disait connecté (session expirée)", () => {
    expect(resolveNavAuthStatus({ hasSession: false, isPending: false, hint: inn })).toBe("out");
  });
  it("en cours de lecture : s'appuie sur la mémoire", () => {
    expect(resolveNavAuthStatus({ hasSession: false, isPending: true, hint: inn })).toBe("in-pending");
    expect(resolveNavAuthStatus({ hasSession: false, isPending: true, hint: out })).toBe("out");
    expect(resolveNavAuthStatus({ hasSession: false, isPending: true, hint: null })).toBe("loading");
  });
});
