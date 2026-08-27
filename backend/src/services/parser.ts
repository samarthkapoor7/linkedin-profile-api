import * as cheerio from "cheerio";
import {
  CertificationEntry,
  EducationEntry,
  ExperienceEntry,
  LinkedInProfile,
} from "../types/schema";

/**
 * Raw shape we normalize into before mapping to LinkedInProfile. Both the
 * Voyager JSON path and the HTML-fallback path produce this intermediate
 * shape so parseProfile() only has one mapping to maintain.
 */
export interface RawProfileData {
  name: string;
  headline: string | null;
  location: string | null;
  about: string | null;
  profileImageUrl: string | null;
  experience: ExperienceEntry[];
  education: EducationEntry[];
  skills: string[];
  certifications: CertificationEntry[];
  languages: string[];
}

export function parseProfile(raw: RawProfileData): LinkedInProfile {
  return {
    name: raw.name.trim(),
    headline: normalizeText(raw.headline),
    location: normalizeText(raw.location),
    about: normalizeText(raw.about),
    profileImageUrl: raw.profileImageUrl,
    experience: raw.experience.map(normalizeExperience),
    education: raw.education.map(normalizeEducation),
    skills: dedupeStrings(raw.skills),
    certifications: raw.certifications,
    languages: dedupeStrings(raw.languages),
  };
}

function normalizeText(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeExperience(entry: ExperienceEntry): ExperienceEntry {
  return {
    title: entry.title.trim(),
    company: entry.company.trim(),
    location: normalizeText(entry.location),
    startDate: normalizeText(entry.startDate),
    endDate: normalizeText(entry.endDate),
    description: normalizeText(entry.description),
  };
}

function normalizeEducation(entry: EducationEntry): EducationEntry {
  return {
    school: entry.school.trim(),
    degree: normalizeText(entry.degree),
    fieldOfStudy: normalizeText(entry.fieldOfStudy),
    startDate: normalizeText(entry.startDate),
    endDate: normalizeText(entry.endDate),
  };
}

function dedupeStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((v) => v.trim()).filter(Boolean)));
}

/**
 * Fallback parser for fields the Voyager JSON response doesn't expose,
 * extracted instead from the rendered profile HTML. Only used for the
 * specific gaps Voyager leaves (e.g. some language entries) - kept
 * deliberately narrow rather than a full HTML-based profile parser.
 */
export function extractLanguagesFromHtml(html: string): string[] {
  const $ = cheerio.load(html);
  const languages: string[] = [];
  $('[data-section="languages"] li').each((_, el) => {
    const text = $(el).text().trim();
    if (text) languages.push(text);
  });
  return languages;
}
