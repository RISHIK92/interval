import type { Topic } from "@interval/db";
import type { GOALS, LEVELS } from "./ports";

// The choices' names as people read them (§5A, ADR-0015), on the web's pages and in the
// app's answers alike.

// The design's goal options (docs/wireframes/app-design.html, screen 1; ADR-0015), each
// drawn in the colour of the topic family it leans on.
export const GOAL_TEXT: Record<
  (typeof GOALS)[number],
  [string, string, Topic]
> = {
  "system-design-interviews": [
    "Pass system design interviews",
    "Battles, estimation, real trade-offs",
    "system-design",
  ],
  "stack-i-use": [
    "Get better at the stack I use",
    "Picks tied to your real projects",
    "databases",
  ],
  "finish-that-book": [
    "Finally finish that book",
    "Split into 4-minute sessions",
    "distributed-systems",
  ],
  "stay-sharp": [
    "Stay sharp, nothing formal",
    "A good mix, no syllabus",
    "backend",
  ],
};

export const TOPIC_NAMES: Record<Topic, string> = {
  "system-design": "System design",
  databases: "Databases",
  "distributed-systems": "Distributed systems",
  backend: "Backend",
  "software-design": "Software design",
};

export const LEVEL_NAMES: Record<(typeof LEVELS)[number], string> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
};
