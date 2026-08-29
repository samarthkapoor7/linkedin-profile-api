import cors from "cors";
import express from "express";
import { env } from "./config/env";
import { profileRouter } from "./routes/profile";

const app = express();

app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.use(profileRouter);

app.use((_req, res) => {
  res.status(404).json({ error: { code: "PROFILE_NOT_FOUND", message: "Not found." } });
});

app.listen(env.port, () => {
  console.log(`LinkedIn Profile API listening on :${env.port}`);
});
