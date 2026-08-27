import { useState } from "react";

interface ExperienceEntry {
  title: string;
  company: string;
  location: string | null;
  startDate: string | null;
  endDate: string | null;
  description: string | null;
}

interface EducationEntry {
  school: string;
  degree: string | null;
  fieldOfStudy: string | null;
  startDate: string | null;
  endDate: string | null;
}

interface CertificationEntry {
  name: string;
  issuer: string | null;
  issueDate: string | null;
}

interface LinkedInProfile {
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

interface ApiError {
  error: { code: string; message: string };
}

export default function App() {
  const [url, setUrl] = useState("https://www.linkedin.com/in/jane-doe");
  const [profile, setProfile] = useState<LinkedInProfile | null>(null);
  const [error, setError] = useState<ApiError["error"] | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setProfile(null);

    try {
      const res = await fetch("/v1/profile", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError((data as ApiError).error);
      } else {
        setProfile(data as LinkedInProfile);
      }
    } catch {
      setError({ code: "NETWORK_ERROR", message: "Could not reach the API." });
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={{ maxWidth: 720, margin: "40px auto", fontFamily: "system-ui, sans-serif", padding: "0 16px" }}>
      <h1>LinkedIn Profile API - Demo</h1>
      <p style={{ color: "#555" }}>
        Paste a LinkedIn profile URL and fetch structured JSON. Runs against fixture data by
        default (see backend README) - try{" "}
        <code>https://www.linkedin.com/in/jane-doe</code>.
      </p>

      <form onSubmit={handleSubmit} style={{ display: "flex", gap: 8, margin: "24px 0" }}>
        <input
          type="text"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://www.linkedin.com/in/someone"
          style={{ flex: 1, padding: 8, fontSize: 14 }}
        />
        <button type="submit" disabled={loading} style={{ padding: "8px 16px" }}>
          {loading ? "Fetching..." : "Fetch"}
        </button>
      </form>

      {error && (
        <div style={{ background: "#fee", border: "1px solid #c00", padding: 12, borderRadius: 6 }}>
          <strong>{error.code}</strong>
          <p style={{ margin: "4px 0 0" }}>{error.message}</p>
        </div>
      )}

      {profile && (
        <pre
          style={{
            background: "#f5f5f5",
            padding: 16,
            borderRadius: 6,
            overflowX: "auto",
            fontSize: 13,
          }}
        >
          {JSON.stringify(profile, null, 2)}
        </pre>
      )}
    </main>
  );
}
