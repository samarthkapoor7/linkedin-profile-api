import { describe, expect, it } from "vitest";
import { extractLanguagesFromHtml, parseProfile, RawProfileData } from "../src/services/parser";
import janeDoe from "./fixtures/jane-doe.json";
import minimalProfile from "./fixtures/minimal-profile.json";

describe("parseProfile", () => {
  it("maps a fully-populated raw profile through unchanged", () => {
    const result = parseProfile(janeDoe as RawProfileData);

    expect(result.name).toBe("Jane Doe");
    expect(result.headline).toBe("Senior Software Engineer at Acme Corp");
    expect(result.experience).toHaveLength(2);
    expect(result.experience[0]).toEqual({
      title: "Senior Software Engineer",
      company: "Acme Corp",
      location: "San Francisco, CA",
      startDate: "2022-03",
      endDate: null,
      description: "Leading the platform infrastructure team.",
    });
    expect(result.education[0].school).toBe("University of California, Berkeley");
    expect(result.certifications[0].name).toBe("AWS Certified Solutions Architect");
    expect(result.languages).toEqual(["English", "Spanish"]);
  });

  it("normalizes empty strings to null for optional text fields", () => {
    const result = parseProfile(minimalProfile as unknown as RawProfileData);

    expect(result.headline).toBeNull();
    expect(result.location).toBeNull();
    expect(result.about).toBeNull();
    expect(result.profileImageUrl).toBeNull();
  });

  it("trims whitespace from the name", () => {
    const result = parseProfile(minimalProfile as unknown as RawProfileData);
    expect(result.name).toBe("John Smith");
  });

  it("dedupes skills case-sensitively and trims whitespace", () => {
    const result = parseProfile(minimalProfile as unknown as RawProfileData);
    // "Java" and "java" are distinct entries (case-sensitive), "SQL" and
    // "  SQL  " collapse to one after trimming.
    expect(result.skills).toEqual(["Java", "java", "SQL"]);
  });

  it("returns empty arrays for profiles with no experience/education", () => {
    const result = parseProfile(minimalProfile as unknown as RawProfileData);
    expect(result.experience).toEqual([]);
    expect(result.education).toEqual([]);
    expect(result.certifications).toEqual([]);
  });

  it("trims whitespace within experience and education entries", () => {
    const raw: RawProfileData = {
      ...(minimalProfile as unknown as RawProfileData),
      experience: [
        {
          title: "  Engineer  ",
          company: "  Acme  ",
          location: "  ",
          startDate: null,
          endDate: null,
          description: null,
        },
      ],
    };
    const result = parseProfile(raw);
    expect(result.experience[0].title).toBe("Engineer");
    expect(result.experience[0].company).toBe("Acme");
    expect(result.experience[0].location).toBeNull();
  });
});

describe("extractLanguagesFromHtml", () => {
  it("extracts language list items from a languages section", () => {
    const html = `
      <div data-section="languages">
        <ul>
          <li>English</li>
          <li>  French  </li>
        </ul>
      </div>
    `;
    expect(extractLanguagesFromHtml(html)).toEqual(["English", "French"]);
  });

  it("returns an empty array when there is no languages section", () => {
    expect(extractLanguagesFromHtml("<div>no languages here</div>")).toEqual([]);
  });
});
