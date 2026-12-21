# Muqayyim — $0 Free Production Deployment Guide

This runs the **100% real Muqayyim microservices stack** with **zero credit card required**:

| Layer | Host | Free Tier |
|---|---|---|
| **Frontend (React + Vite)** | **Vercel** | Free forever |
| **Database (3 DBs: `core_db`, `ai_db`, `interview_db`)** | **MongoDB Atlas M0** | Free forever (512 MB) |
| **All 4 Backend Services** (`API Gateway`, `CoreServices`, `AIServices` + PyTorch/FAISS, `InterviewService`) | **Hugging Face Docker Space** | Free forever (16 GB RAM, 2 vCPU) |
| **Email Verification / Reset** | **Gmail SMTP (App Password)** | Free forever |

---

## Step 1 — Free MongoDB Atlas M0 Cluster (~2 mins)
1. Go to https://cloud.mongodb.com (sign in with Google, no card required).
2. Create an **M0 Free** cluster.
3. Under **Database Access**, create a user & password (save both).
4. Under **Network Access**, add IP `0.0.0.0/0` (allows Hugging Face Space to connect).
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

## Step 3 — Create Hugging Face Docker Space (~2 mins)
1. Go to https://huggingface.co/new-space (no card required).
2. Settings:
   - **Space name:** `muqayyim-api`
   - **SDK:** **Docker** → **Blank**
   - **Hardware:** **CPU basic (Free — 2 vCPU, 16 GB RAM)**
   - **Visibility:** Public (required for free browser requests)
3. Add a `README.md` at the root of the Space repo with this YAML header:
   ```yaml
   ---
   title: Muqayyim API
   emoji: 🧠
   colorFrom: indigo
   colorTo: purple
   sdk: docker
   app_port: 7860
   ---
   ```
4. Push this repository (`https://github.com/Hamadkhattak/muqayyim`) to the Space's Git remote:
   ```bash
   git remote add hf https://huggingface.co/spaces/<YOUR_HF_USERNAME>/muqayyim-api
   git push hf main
   ```
5. In the Space's **Settings → Variables and secrets**, add these **Secrets**:
   | Secret | Value |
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

   *(Optional: override `LLM_MODEL` if your Gemini key uses a different model, e.g. `gemini-2.5-flash` or `gemini-2.0-flash`.)*

6. Your live backend URL will be:
   ```
   https://<YOUR_HF_USERNAME>-muqayyim-api.hf.space
   ```
   Check `https://<YOUR_HF_USERNAME>-muqayyim-api.hf.space/health` once the Space shows **Running**.

---

## Step 4 — Connect Vercel Frontend to the Live Space
Set `VITE_API_BASE_URL` to your Hugging Face Space URL in Vercel (`CoreServices/frontend`) and redeploy:
```bash
cd CoreServices/frontend
vercel env add VITE_API_BASE_URL production
vercel deploy --prod --yes
```

All real services — JWT auth, Gmail verification, CV parsing, `bge-small` + FAISS career matching, Gemini quizzes & learning paths, adaptive voice mock interviews, and the Admin panel — will now run 100% live!
