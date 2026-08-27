import cookieSession from "cookie-session";
import express from "express";
import { env } from "./config/env";
import { authRouter } from "./routes/auth";
import { profileRouter } from "./routes/profile";

const app = express();

app.use(express.json());
app.use(
  cookieSession({
    name: "session",
    keys: [env.sessionSecret],
    maxAge: 24 * 60 * 60 * 1000,
    httpOnly: true,
    sameSite: "lax",
  }),
);

app.get("/health", (_req, res) => {
  res.json({ ok: true, liveMode: env.liveMode });
});

app.use(authRouter);
app.use(profileRouter);

app.use((_req, res) => {
  res.status(404).json({ error: { code: "PROFILE_NOT_FOUND", message: "Not found." } });
});

app.listen(env.port, () => {
  console.log(`LinkedIn Profile API listening on :${env.port} (liveMode=${env.liveMode})`);
});
