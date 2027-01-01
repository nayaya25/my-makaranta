import { beforeEach, describe, expect, it } from "vitest";
import { session } from "./auth";

const user = { id: "u1", phone: null, email: "t@example.com", schoolId: "s1", identityType: "STAFF" };

beforeEach(() => localStorage.clear());

describe("session owner", () => {
  it("follows the school in the login token after a context switch", () => {
    const claims = btoa(JSON.stringify({ sub: "p1", sch: "s2" })).replace(/=+$/, "");
    session.save(`h.${claims}.sig`, user);
    expect(session.user()?.schoolId).toBe("s2");
    expect(session.owner()).toBe("s2|u1");
  });

  it("is the user's own school when the token names none, and nobody when signed out", () => {
    session.save("token", user);
    expect(session.owner()).toBe("s1|u1");
    session.clear();
    expect(session.owner()).toBeNull();
  });
});

describe("saved permissions", () => {
  it("survive a reload so menus work offline", () => {
    session.save("token", user);
    session.savePermissions(["attendance.view"]);
    expect(session.permissions()).toEqual(["attendance.view"]);
  });

  it("are dropped on sign-out", () => {
    session.savePermissions(["attendance.view"]);
    session.clear();
    expect(session.permissions()).toEqual([]);
  });

  it("are dropped when another user or school signs in", () => {
    session.savePermissions(["attendance.view"]);
    session.save("other-token", user);
    expect(session.permissions()).toEqual([]);
  });
});
