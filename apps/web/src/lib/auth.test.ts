import { beforeEach, describe, expect, it } from "vitest";
import { session } from "./auth";

const user = { id: "u1", phone: null, email: "t@example.com", schoolId: "s1", identityType: "STAFF" };

beforeEach(() => localStorage.clear());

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
