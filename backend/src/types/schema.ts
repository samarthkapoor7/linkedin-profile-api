export interface ExperienceEntry {
  title: string;
  company: string;
  location: string | null;
  startDate: string | null;
  endDate: string | null;
  description: string | null;
}

export interface EducationEntry {
  school: string;
  degree: string | null;
  fieldOfStudy: string | null;
  startDate: string | null;
  endDate: string | null;
}

export interface CertificationEntry {
  name: string;
  issuer: string | null;
  issueDate: string | null;
}

export interface LinkedInProfile {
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

export type ErrorCode =
  | "INVALID_URL"
  | "PROFILE_NOT_FOUND"
  | "PROFILE_PRIVATE"
  | "SESSION_EXPIRED"
  | "RATE_LIMITED"
  | "UPSTREAM_ERROR";

export class ProfileApiError extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ProfileApiError";
  }
}
