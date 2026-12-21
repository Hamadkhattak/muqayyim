import express from "express";
import {
  getProfile,
  upsertProfile,
  fetchGitHubRepos,
  extractSkills,
  addSkill,
} from "../controllers/profileController.js";
import authMiddleware from "../middleware/auth.js";

const router = express.Router();
router.use(authMiddleware);

router.get("/", getProfile);
router.put("/", upsertProfile);
router.post("/save", upsertProfile);
router.post("/github", fetchGitHubRepos);
router.post("/extract-skills", extractSkills);
router.post("/skills", addSkill); // Module 9: "Add to my skills"

export default router;
