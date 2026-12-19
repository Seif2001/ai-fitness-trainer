import Anthropic from "@anthropic-ai/sdk";
import cors from "cors";
import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { PERSONAS } from "./personas.js";
import { ChatRequestSchema, PlanRequestSchema } from "./schemas.js";
import {
  TrainerRefusalError,
  chat,
  generateMealPlan,
  generateNudges,
  generateWorkoutPlan,
} from "./trainer.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "256kb" }));

// Optional shared secret so random people can't spend your API credits.
const SECRET = process.env.APP_SHARED_SECRET;
app.use("/api", (req, res, next) => {
  if (SECRET && req.header("x-app-secret") !== SECRET) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
});

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/personas", (_req, res) => {
  res.json(Object.values(PERSONAS).map(({ id, name, tagline }) => ({ id, name, tagline })));
});

app.post("/api/chat", async (req, res, next) => {
  try {
    const body = ChatRequestSchema.parse(req.body);
    const reply = await chat(body.personaId, body.profile, body.context, body.messages);
    res.json({ reply });
  } catch (err) {
    next(err);
  }
});

app.post("/api/workout-plan", async (req, res, next) => {
  try {
    const body = PlanRequestSchema.parse(req.body);
    res.json(await generateWorkoutPlan(body.personaId, body.profile, body.feedback));
  } catch (err) {
    next(err);
  }
});

app.post("/api/meal-plan", async (req, res, next) => {
  try {
    const body = PlanRequestSchema.parse(req.body);
    res.json(await generateMealPlan(body.personaId, body.profile, body.feedback));
  } catch (err) {
    next(err);
  }
});

app.post("/api/nudges", async (req, res, next) => {
  try {
    const body = PlanRequestSchema.parse(req.body);
    res.json(await generateNudges(body.personaId, body.profile));
  } catch (err) {
    next(err);
  }
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: "Invalid request", issues: err.issues });
  } else if (err instanceof TrainerRefusalError) {
    res.status(422).json({ error: "Your trainer couldn't help with that request." });
  } else if (err instanceof Anthropic.RateLimitError) {
    res.status(429).json({ error: "Your trainer is busy. Try again in a moment." });
  } else if (err instanceof Anthropic.CredentialsError || err instanceof Anthropic.AuthenticationError) {
    console.error("Claude API credentials are missing or invalid");
    res.status(500).json({ error: "Server is not configured" });
  } else if (err instanceof Anthropic.APIError) {
    console.error(`Claude API error ${err.status}:`, err.message);
    res.status(502).json({ error: "Your trainer is unavailable right now." });
  } else {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => {
  console.log(`AI trainer API listening on http://localhost:${port}`);
});
