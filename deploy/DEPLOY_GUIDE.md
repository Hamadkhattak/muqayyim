# Muqayyim — $0 Free Production Deployment Guide

This runs the **100% real Muqayyim microservices stack** with **zero credit card required**:

| Layer | Host | Free Tier |
|---|---|---|
| **Frontend (React + Vite)** | **Vercel** | Free forever |
| **Database (3 DBs: `core_db`, `ai_db`, `interview_db`)** | **MongoDB Atlas M0** | Free forever (512 MB) |
| **All 4 Backend Services** (`API Gateway`, `CoreServices`, `AIServices` + `fastembed` ONNX `bge-small` + FAISS, `InterviewService`) | **Render Free Docker Web Service** | Free forever (512 MB RAM, no card required) |
| **Email Verification / Reset** | **Gmail SMTP (App Password)** | Free forever |

> **Why `fastembed` ONNX in Docker?** Replacing ~1.2 GB PyTorch with `fastembed` runs the **exact same `BAAI/bge-small-en-v1.5` 384-dim embedding model** inside Render Free's 512 MB RAM limit (preserving the benchmarked `0.73` similarity threshold). Local development still defaults to `EMBEDDING_BACKEND=sentence_transformers`. Optional: set `EMBEDDING_BACKEND=hf_api` + `HF_TOKEN` for ~0 MB local model RAM via Hugging Face Inference API.

---

## Step 1 — Free MongoDB Atlas M0 Cluster (~2 mins)
1. Go to https://cloud.mongodb.com (sign in with Google, no card required).
2. Create an **M0 Free** cluster.
3. Under **Database Access**, create a user & password (save both).
4. Under **Network Access**, add IP `0.0.0.0/0` (allows Render to connect).
5. Click **Connect → Drivers** and copy your connection string:
   ```
   mongodb+srv://<user>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority
   ```

---

## Step 2 — Gmail App Password (~1 min)
1. Go to https://myaccount.google.com/security → enable **2-Step Verification** if off.
2. Search **App passwords** → create one named `Muqayyim`.
3. Copy the 16-character password (no spaces).

---

## Step 3 — Deploy Backend on Render Free (~2 mins, no card)
1. Go to https://dashboard.render.com and sign in with GitHub (no credit card required for Free services).
2. Either:
   - **Web Service (recommended):** Click **New + → Web Service** → connect `Hamadkhattak/muqayyim` → set **Runtime** to **Docker** and **Instance Type** to **Free ($0/month)**.
   - **Blueprint:** Click **New + → Blueprint** → select `Hamadkhattak/muqayyim` (picks up `render.yaml` automatically).
3. Add these **Environment Variables** before clicking Deploy:
   | Key | Value |
   |---|---|
   | `MONGODB_URL` | Your Atlas `mongodb+srv://...` URI |
   | `GEMINI_API_KEY` | Your Google AI Studio Gemini API key *(auto-mapped to `LLM_API_KEY`, `GEMINI_API_KEY_ASSESSMENT`, and `GEMINI_API_KEY_INTERVIEW`)* |
   | `JWT_SECRET` | Any 64-char random hex string |
   | `INTERNAL_API_KEY` | Any 64-char random hex string |
   | `VERIFICATION_CODE_SECRET` | Any 64-char random hex string (min 32 chars) |
   | `EMAIL_SERVICE` | `gmail` |
   | `EMAIL_USER` | Your Gmail address |
   | `EMAIL_PASSWORD` | Your 16-char Gmail App Password |
   | `ADMIN_SEED_EMAIL` | Email for the seeded admin account |
   | `ADMIN_SEED_PASSWORD` | Password for the seeded admin account |
   | `FRONTEND_URL` | `https://muqayyim-opal.vercel.app` |
   | `EMBEDDING_BACKEND` | `fastembed` *(or `hf_api` with `HF_TOKEN` for zero local model RAM)* |
   | `SEED_CURATED_PROFESSIONS` | `true` *(auto-seeds 19 curated IT roles on first startup)* |
   | `PROFESSION_SOURCES` | `curated,manual` |

   *(Optional: override `LLM_MODEL` if your Gemini key uses a different model, e.g. `gemini-2.5-flash` or `gemini-2.0-flash`.)*

4. Click **Deploy Web Service**. Once it shows **Live**, verify:
   ```
   https://<YOUR-RENDER-SERVICE>.onrender.com/health
   ```
   *(Note: Render Free spins down after 15 min of inactivity; the first request after sleep takes ~30–60 seconds to wake up.)*

---

## Step 4 — Connect Vercel Frontend to the Live Render Backend
Set `VITE_API_BASE_URL` to your Render URL in Vercel (`CoreServices/frontend`) and redeploy:
```bash
cd CoreServices/frontend
vercel env add VITE_API_BASE_URL production
vercel deploy --prod --yes
```

All real services — JWT auth, Gmail verification, CV parsing, `bge-small` + FAISS career matching (with 19 curated IT roles auto-seeded), Gemini quizzes & learning paths, adaptive mock interviews, and the Admin panel — will now run 100% live!
