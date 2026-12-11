import { describe, expect, it } from "vitest";

import { firstName, greeting, greetingFor } from "./greeting";

const at = (h: number) => new Date(2026, 11, 11, h, 30);

describe("greeting", () => {
  it("follows the local hour", () => {
    expect(greeting(at(4))).toBe("Hello");
    expect(greeting(at(5))).toBe("Good morning");
    expect(greeting(at(11))).toBe("Good morning");
    expect(greeting(at(12))).toBe("Good afternoon");
    expect(greeting(at(16))).toBe("Good afternoon");
    expect(greeting(at(17))).toBe("Good evening");
    expect(greeting(at(21))).toBe("Good evening");
    expect(greeting(at(22))).toBe("Hello");
  });

  it("adds the first name when known", () => {
    expect(greetingFor("Abid Nasim", at(14))).toBe("Good afternoon, Abid");
    expect(greetingFor("  Abid  ", at(9))).toBe("Good morning, Abid");
    expect(greetingFor(null, at(9))).toBe("Good morning");
    expect(firstName("")).toBe("");
  });
});
