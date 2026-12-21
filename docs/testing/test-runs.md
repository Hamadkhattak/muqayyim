# Test runs

Appended automatically by `scripts/run_all_tests` (one entry per run, newest last).
Machine-readable copies: `docs/testing/runs/*.json`. Full console output: `docs/testing/runs/raw/` (git-ignored, kept locally).

## 2026-10-15 23:47 Pakistan Standard Time · `99f540a` (main, clean)

Commit: Add a permanent test record: run_all_tests, TEST_LOG, TEST_CATALOG  
Result: **PASS** · total time 240 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 506 passed, 0 failed, 1 skipped, 4 deselected | 149.3 s | `506 passed, 1 skipped, 4 deselected in 149.27s (0:02:29)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 507 deselected | 18.2 s | `2 passed, 507 deselected, 2 xfailed in 18.19s` |
| CoreServices Jest | ✅ 247 passed, 0 failed | 50.3 s | `Tests: 247 passed, 247 total \| Test Suites: 20 passed, 20 total` |
| API Gateway Jest | ✅ 62 passed, 0 failed | 4.6 s | `Tests: 62 passed, 62 total \| Test Suites: 9 passed, 9 total` |
| Frontend node --test + Vitest | ✅ 46 passed (25 node + 21 Vitest), 0 failed | 5.0 s | `node --test: pass 25, fail 0 (0.2s) \| Vitest: 21 passed (21) (4.8s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-16 00:00 Pakistan Standard Time · `dd2fce2` (main, clean)

Commit: Record the first full test run (99f540a): all suites pass  
Result: **PASS** · total time 261 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 506 passed, 0 failed, 1 skipped, 4 deselected | 155.5 s | `506 passed, 1 skipped, 4 deselected in 155.54s (0:02:35)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 507 deselected | 22.7 s | `2 passed, 507 deselected, 2 xfailed in 22.68s` |
| CoreServices Jest | ✅ 247 passed, 0 failed | 57.5 s | `Tests: 247 passed, 247 total \| Test Suites: 20 passed, 20 total` |
| API Gateway Jest | ✅ 62 passed, 0 failed | 5.1 s | `Tests: 62 passed, 62 total \| Test Suites: 9 passed, 9 total` |
| Frontend node --test + Vitest | ✅ 46 passed (25 node + 21 Vitest), 0 failed | 5.4 s | `node --test: pass 25, fail 0 (0.2s) \| Vitest: 21 passed (21) (5.2s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-16 00:22 Pakistan Standard Time · `dd2fce2` (main, 18 uncommitted change(s))

Commit: Record the first full test run (99f540a): all suites pass  
Result: **PASS** · total time 254 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 508 passed, 0 failed, 1 skipped, 4 deselected | 152.8 s | `508 passed, 1 skipped, 4 deselected in 152.79s (0:02:32)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 509 deselected | 20.0 s | `2 passed, 509 deselected, 2 xfailed in 20.03s` |
| CoreServices Jest | ✅ 247 passed, 0 failed | 51.9 s | `Tests: 247 passed, 247 total \| Test Suites: 20 passed, 20 total` |
| API Gateway Jest | ✅ 62 passed, 0 failed | 4.6 s | `Tests: 62 passed, 62 total \| Test Suites: 9 passed, 9 total` |
| Frontend node --test + Vitest | ✅ 101 passed (31 node + 70 Vitest), 0 failed | 9.8 s | `node --test: pass 31, fail 0 (0.2s) \| Vitest: 70 passed (70) (9.6s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-16 00:27 Pakistan Standard Time · `dd2fce2` (main, 20 uncommitted change(s))

Commit: Record the first full test run (99f540a): all suites pass  
Result: **PASS** · total time 252 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 508 passed, 0 failed, 1 skipped, 4 deselected | 143.7 s | `508 passed, 1 skipped, 4 deselected in 143.72s (0:02:23)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 509 deselected | 23.7 s | `2 passed, 509 deselected, 2 xfailed in 23.71s` |
| CoreServices Jest | ✅ 247 passed, 0 failed | 56.4 s | `Tests: 247 passed, 247 total \| Test Suites: 20 passed, 20 total` |
| API Gateway Jest | ✅ 62 passed, 0 failed | 4.8 s | `Tests: 62 passed, 62 total \| Test Suites: 9 passed, 9 total` |
| Frontend node --test + Vitest | ✅ 101 passed (31 node + 70 Vitest), 0 failed | 10.3 s | `node --test: pass 31, fail 0 (0.2s) \| Vitest: 70 passed (70) (10.1s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-16 01:08 Pakistan Standard Time · `30ada9f` (main, 2 uncommitted change(s))

Commit: 9c Part 8: Admin UI for professions and skills  
Result: **PASS** · total time 168 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 508 passed, 0 failed, 1 skipped, 4 deselected | 97.1 s | `508 passed, 1 skipped, 4 deselected in 97.07s (0:01:37)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 509 deselected | 12.5 s | `2 passed, 509 deselected, 2 xfailed in 12.47s` |
| CoreServices Jest | ✅ 247 passed, 0 failed | 36.2 s | `Tests: 247 passed, 247 total \| Test Suites: 20 passed, 20 total` |
| API Gateway Jest | ✅ 62 passed, 0 failed | 4.4 s | `Tests: 62 passed, 62 total \| Test Suites: 9 passed, 9 total` |
| Frontend node --test + Vitest | ✅ 101 passed (31 node + 70 Vitest), 0 failed | 9.7 s | `node --test: pass 31, fail 0 (0.2s) \| Vitest: 70 passed (70) (9.5s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-16 09:49 Pakistan Standard Time · `399b120` (main, 2 uncommitted change(s))

Commit: Record the Part 8 walkthrough (16/16) and the post-clean-up run  
Result: **FAIL** · total time 655 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 517 passed, 0 failed, 1 skipped, 4 deselected | 238.3 s | `517 passed, 1 skipped, 4 deselected in 238.28s (0:03:58)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 518 deselected | 37.8 s | `2 passed, 518 deselected, 2 xfailed in 37.76s` |
| CoreServices Jest | ✅ 247 passed, 0 failed | 182.5 s | `Tests: 247 passed, 247 total \| Test Suites: 20 passed, 20 total` |
| API Gateway Jest | ❌ 61 passed, 1 failed | 19.6 s | `Tests: 1 failed, 61 passed, 62 total \| Test Suites: 1 failed, 8 passed, 9 total` |
| Frontend node --test + Vitest | ✅ 101 passed (31 node + 70 Vitest), 0 failed | 96.9 s | `node --test: pass 31, fail 0 (0.6s) \| Vitest: 70 passed (70) (96.3s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-16 10:02 Pakistan Standard Time · `399b120` (main, 5 uncommitted change(s))

Commit: Record the Part 8 walkthrough (16/16) and the post-clean-up run  
Result: **PASS** · total time 438 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 517 passed, 0 failed, 1 skipped, 4 deselected | 238.2 s | `517 passed, 1 skipped, 4 deselected in 238.19s (0:03:58)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 518 deselected | 41.8 s | `2 passed, 518 deselected, 2 xfailed in 41.80s` |
| CoreServices Jest | ✅ 247 passed, 0 failed | 120.9 s | `Tests: 247 passed, 247 total \| Test Suites: 20 passed, 20 total` |
| API Gateway Jest | ✅ 62 passed, 0 failed | 5.0 s | `Tests: 62 passed, 62 total \| Test Suites: 9 passed, 9 total` |
| Frontend node --test + Vitest | ✅ 101 passed (31 node + 70 Vitest), 0 failed | 13.9 s | `node --test: pass 31, fail 0 (0.3s) \| Vitest: 70 passed (70) (13.7s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-16 10:19 Pakistan Standard Time · `25a8044` (main, clean)

Commit: TEST_LOG: the LibreOffice skip is expected; .doc support stays as it is  
Result: **PASS** · total time 288 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 517 passed, 0 failed, 1 skipped, 4 deselected | 193.3 s | `517 passed, 1 skipped, 4 deselected in 193.28s (0:03:13)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 518 deselected | 14.1 s | `2 passed, 518 deselected, 2 xfailed in 14.13s` |
| CoreServices Jest | ✅ 247 passed, 0 failed | 53.6 s | `Tests: 247 passed, 247 total \| Test Suites: 20 passed, 20 total` |
| API Gateway Jest | ✅ 62 passed, 0 failed | 4.7 s | `Tests: 62 passed, 62 total \| Test Suites: 9 passed, 9 total` |
| Frontend node --test + Vitest | ✅ 101 passed (31 node + 70 Vitest), 0 failed | 10.1 s | `node --test: pass 31, fail 0 (0.2s) \| Vitest: 70 passed (70) (9.8s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-16 11:11 Pakistan Standard Time · `3deea26` (main, 3 uncommitted change(s))

Commit: Exclude ISCO 3521 from the ESCO selection (Module 5, FR7.2)  
Result: **PASS** · total time 172 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 535 passed, 0 failed, 1 skipped, 4 deselected | 107.7 s | `535 passed, 1 skipped, 4 deselected in 107.65s (0:01:47)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 536 deselected | 8.9 s | `2 passed, 536 deselected, 2 xfailed in 8.90s` |
| CoreServices Jest | ✅ 247 passed, 0 failed | 34.6 s | `Tests: 247 passed, 247 total \| Test Suites: 20 passed, 20 total` |
| API Gateway Jest | ✅ 62 passed, 0 failed | 4.1 s | `Tests: 62 passed, 62 total \| Test Suites: 9 passed, 9 total` |
| Frontend node --test + Vitest | ✅ 101 passed (31 node + 70 Vitest), 0 failed | 9.4 s | `node --test: pass 31, fail 0 (0.2s) \| Vitest: 70 passed (70) (9.2s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-16 11:37 Pakistan Standard Time · `f0efb58` (main, 9 uncommitted change(s))

Commit: Deactivation reason: tell "not in dataset" from "excluded by role filter"  
Result: **PASS** · total time 473 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 541 passed, 0 failed, 1 skipped, 4 deselected | 243.6 s | `541 passed, 1 skipped, 4 deselected in 243.60s (0:04:03)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 542 deselected | 39.0 s | `2 passed, 542 deselected, 2 xfailed in 39.04s` |
| CoreServices Jest | ✅ 263 passed, 0 failed | 129.8 s | `Tests: 263 passed, 263 total \| Test Suites: 21 passed, 21 total` |
| API Gateway Jest | ✅ 67 passed, 0 failed | 8.5 s | `Tests: 67 passed, 67 total \| Test Suites: 10 passed, 10 total` |
| Frontend node --test + Vitest | ✅ 101 passed (31 node + 70 Vitest), 0 failed | 25.9 s | `node --test: pass 31, fail 0 (0.6s) \| Vitest: 70 passed (70) (25.3s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-16 20:40 Pakistan Standard Time · `ef001ec` (main, 7 uncommitted change(s))

Commit: Module 5 Part 2: career matching API (AI routes, Core pass-through, gateway)  
Result: **FAIL** · total time 456 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 541 passed, 0 failed, 1 skipped, 4 deselected | 241.7 s | `541 passed, 1 skipped, 4 deselected in 241.71s (0:04:01)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 542 deselected | 43.4 s | `2 passed, 542 deselected, 2 xfailed in 43.39s` |
| CoreServices Jest | ✅ 263 passed, 0 failed | 128.8 s | `Tests: 263 passed, 263 total \| Test Suites: 21 passed, 21 total` |
| API Gateway Jest | ✅ 67 passed, 0 failed | 5.7 s | `Tests: 67 passed, 67 total \| Test Suites: 10 passed, 10 total` |
| Frontend node --test + Vitest | ❌ 123 passed (36 node + 87 Vitest), 1 failed | 17.3 s | `node --test: pass 36, fail 0 (0.3s) \| Vitest: 1 failed \| 87 passed (88) (17.0s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-16 20:50 Pakistan Standard Time · `ef001ec` (main, 9 uncommitted change(s))

Commit: Module 5 Part 2: career matching API (AI routes, Core pass-through, gateway)  
Result: **PASS** · total time 474 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 541 passed, 0 failed, 1 skipped, 4 deselected | 252.0 s | `541 passed, 1 skipped, 4 deselected in 252.02s (0:04:12)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 542 deselected | 44.6 s | `2 passed, 542 deselected, 2 xfailed in 44.64s` |
| CoreServices Jest | ✅ 263 passed, 0 failed | 128.1 s | `Tests: 263 passed, 263 total \| Test Suites: 21 passed, 21 total` |
| API Gateway Jest | ✅ 67 passed, 0 failed | 7.0 s | `Tests: 67 passed, 67 total \| Test Suites: 10 passed, 10 total` |
| Frontend node --test + Vitest | ✅ 124 passed (36 node + 88 Vitest), 0 failed | 20.3 s | `node --test: pass 36, fail 0 (0.3s) \| Vitest: 88 passed (88) (20.0s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-16 21:40 Pakistan Standard Time · `205bca1` (main, 5 uncommitted change(s))

Commit: Module 5 evaluation: expectations first (8 sanity profiles, fixed pass mark)  
Result: **PASS** · total time 419 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 541 passed, 0 failed, 1 skipped, 4 deselected | 150.1 s | `541 passed, 1 skipped, 4 deselected in 150.10s (0:02:30)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 542 deselected | 65.0 s | `2 passed, 542 deselected, 2 xfailed in 65.02s (0:01:05)` |
| CoreServices Jest | ✅ 263 passed, 0 failed | 100.0 s | `Tests: 263 passed, 263 total \| Test Suites: 21 passed, 21 total` |
| API Gateway Jest | ✅ 67 passed, 0 failed | 9.6 s | `Tests: 67 passed, 67 total \| Test Suites: 10 passed, 10 total` |
| Frontend node --test + Vitest | ✅ 124 passed (36 node + 88 Vitest), 0 failed | 52.2 s | `node --test: pass 36, fail 0 (0.2s) \| Vitest: 88 passed (88) (52.0s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-17 10:31 Pakistan Standard Time · `8ef709a` (main, 11 uncommitted change(s))

Commit: Module 5.1 sandbox: ESCO phrase mapping, steps A-C (nothing adopted)  
Result: **PASS** · total time 401 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 573 passed, 0 failed, 1 skipped, 5 deselected | 150.8 s | `573 passed, 1 skipped, 5 deselected in 150.84s (0:02:30)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 575 deselected | 60.3 s | `2 passed, 575 deselected, 2 xfailed in 60.27s (0:01:00)` |
| CoreServices Jest | ✅ 263 passed, 0 failed | 86.6 s | `Tests: 263 passed, 263 total \| Test Suites: 21 passed, 21 total` |
| API Gateway Jest | ✅ 67 passed, 0 failed | 11.0 s | `Tests: 67 passed, 67 total \| Test Suites: 10 passed, 10 total` |
| Frontend node --test + Vitest | ✅ 124 passed (36 node + 88 Vitest), 0 failed | 52.4 s | `node --test: pass 36, fail 0 (0.2s) \| Vitest: 88 passed (88) (52.1s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-17 11:13 Pakistan Standard Time · `84f95f5` (main, 23 uncommitted change(s))

Commit: 12 Part 1: shared LLM client in AIServices (Gemini + fake, limits, cache, privacy)  
Result: **PASS** · total time 449 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 584 passed, 0 failed, 1 skipped, 5 deselected | 264.6 s | `584 passed, 1 skipped, 5 deselected in 264.63s (0:04:24)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 586 deselected | 34.1 s | `2 passed, 586 deselected, 2 xfailed in 34.14s` |
| CoreServices Jest | ✅ 281 passed, 0 failed | 117.5 s | `Tests: 281 passed, 281 total \| Test Suites: 22 passed, 22 total` |
| API Gateway Jest | ✅ 76 passed, 0 failed | 4.7 s | `Tests: 76 passed, 76 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 141 passed (39 node + 102 Vitest), 0 failed | 11.1 s | `node --test: pass 39, fail 0 (0.2s) \| Vitest: 102 passed (102) (10.9s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-17 11:47 Pakistan Standard Time · `d5c50da` (main, 9 uncommitted change(s))

Commit: 12 Part 2: CV assist with consent, server-built facts, truthfulness post-check and review  
Result: **PASS** · total time 434 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 587 passed, 0 failed, 1 skipped, 5 deselected | 242.6 s | `587 passed, 1 skipped, 5 deselected in 242.57s (0:04:02)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 589 deselected | 31.2 s | `2 passed, 589 deselected, 2 xfailed in 31.17s` |
| CoreServices Jest | ✅ 291 passed, 0 failed | 124.2 s | `Tests: 291 passed, 291 total \| Test Suites: 22 passed, 22 total` |
| API Gateway Jest | ✅ 76 passed, 0 failed | 4.8 s | `Tests: 76 passed, 76 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 141 passed (39 node + 102 Vitest), 0 failed | 15.4 s | `node --test: pass 39, fail 0 (0.2s) \| Vitest: 102 passed (102) (15.2s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-17 16:46 Pakistan Standard Time · `8ada6f8` (main, 22 uncommitted change(s))

Commit: adding 0.0.0.0 to the server starting  
Result: **PASS** · total time 229 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 598 passed, 0 failed, 1 skipped, 5 deselected | 148.2 s | `598 passed, 1 skipped, 5 deselected in 148.21s (0:02:28)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 600 deselected | 9.8 s | `2 passed, 600 deselected, 2 xfailed in 9.81s` |
| CoreServices Jest | ✅ 291 passed, 0 failed | 41.0 s | `Tests: 291 passed, 291 total \| Test Suites: 22 passed, 22 total` |
| API Gateway Jest | ✅ 76 passed, 0 failed | 5.0 s | `Tests: 76 passed, 76 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 146 passed (40 node + 106 Vitest), 0 failed | 17.0 s | `node --test: pass 40, fail 0 (0.2s) \| Vitest: 106 passed (106) (16.8s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-17 22:58 Pakistan Standard Time · `679def1` (main, 10 uncommitted change(s)) — INTERRUPTED. Not counted

Commit: Module 5.2: UI for hints, curated source and retired ESCO  
Result: **INTERRUPTED. Not counted** (the laptop slept during the run: the AI suite hit the 60-minute timeout; the timings are inflated by the sleep) · recorded result FAIL · total time 38916 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ❌ 0 passed, 0 failed | 38366 s (wall) | `` |
| AIServices pytest -m slow (real model) | ❌ 1 passed, 1 failed, 2 xfailed, 635 deselected | 149.3 s | `1 failed, 1 passed, 635 deselected, 2 xfailed in 149.26s (0:02:29)` |
| CoreServices Jest | ✅ 293 passed, 0 failed | 191.4 s | `Tests: 293 passed, 293 total \| Test Suites: 22 passed, 22 total` |
| API Gateway Jest | ✅ 76 passed, 0 failed | 17.3 s | `Tests: 76 passed, 76 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 151 passed (41 node + 110 Vitest), 0 failed | 119.6 s | `node --test: pass 41, fail 0 (0.3s) \| Vitest: 110 passed (110) (119.2s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-18 16:26 Pakistan Standard Time · `91512af` (main, 1 uncommitted change(s))

Commit: Fix test_curated_import: start before any curated publish (no dataset file)  
Result: **PASS** · total time 412 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 664 passed, 0 failed, 1 skipped, 5 deselected | 214.1 s | `664 passed, 1 skipped, 5 deselected in 214.09s (0:03:34)` |
| CoreServices Jest | ✅ 306 passed, 0 failed | 124.5 s | `Tests: 306 passed, 306 total \| Test Suites: 23 passed, 23 total` |
| API Gateway Jest | ✅ 82 passed, 0 failed | 8.6 s | `Tests: 82 passed, 82 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 167 passed (45 node + 122 Vitest), 0 failed | 51.1 s | `node --test: pass 45, fail 0 (0.7s) \| Vitest: 122 passed (122) (50.4s)` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-10-18 16:33 Pakistan Standard Time · `91512af` (main, 10 uncommitted change(s))

Commit: Fix test_curated_import: start before any curated publish (no dataset file)  
Result: **PASS** · total time 44 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 666 deselected | 36.8 s | `2 passed, 666 deselected, 2 xfailed in 36.77s` |

Environment: Windows 11 (10.0.26200); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-03 00:02 Pakistan Standard Time · `1bd2628` (main, 9 uncommitted change(s))

Commit: Module 7 Part 2: quiz topics, generation, question bank, dedup, per-feature API key profiles  
Result: **PASS** · total time 307 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 722 passed, 0 failed, 1 skipped, 6 deselected | 173.4 s | `722 passed, 1 skipped, 6 deselected in 173.37s (0:02:53)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 725 deselected | 38.2 s | `2 passed, 725 deselected, 2 xfailed in 38.23s` |
| CoreServices Jest | ✅ 310 passed, 0 failed | 54.5 s | `Tests: 310 passed, 310 total \| Test Suites: 23 passed, 23 total` |
| API Gateway Jest | ✅ 82 passed, 0 failed | 5.7 s | `Tests: 82 passed, 82 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 170 passed (46 node + 124 Vitest), 0 failed | 17.1 s | `node --test: pass 46, fail 0 (0.2s) \| Vitest: 124 passed (124) (16.9s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-03 11:07 Pakistan Standard Time · `1bd2628` (main, 16 uncommitted change(s))

Commit: Module 7 Part 2: quiz topics, generation, question bank, dedup, per-feature API key profiles  
Result: **PASS** · total time 539 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 724 passed, 0 failed, 1 skipped, 6 deselected | 282.2 s | `724 passed, 1 skipped, 6 deselected in 282.16s (0:04:42)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 727 deselected | 76.2 s | `2 passed, 727 deselected, 2 xfailed in 76.15s (0:01:16)` |
| CoreServices Jest | ✅ 310 passed, 0 failed | 121.6 s | `Tests: 310 passed, 310 total \| Test Suites: 23 passed, 23 total` |
| API Gateway Jest | ✅ 82 passed, 0 failed | 7.8 s | `Tests: 82 passed, 82 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 170 passed (46 node + 124 Vitest), 0 failed | 21.9 s | `node --test: pass 46, fail 0 (0.5s) \| Vitest: 124 passed (124) (21.4s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-03 11:41 Pakistan Standard Time · `2f13741` (main, 3 uncommitted change(s))

Commit: Module 7 Part 3: short-answer grading, quiz_seen deletion on account delete, stem-hash unique index, safe check-name logging, live-check test, test records  
Result: **PASS** · total time 602 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 725 passed, 0 failed, 1 skipped, 6 deselected | 265.2 s | `725 passed, 1 skipped, 6 deselected in 265.24s (0:04:25)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 728 deselected | 41.5 s | `2 passed, 728 deselected, 2 xfailed in 41.48s` |
| CoreServices Jest | ✅ 310 passed, 0 failed | 192.2 s | `Tests: 310 passed, 310 total \| Test Suites: 23 passed, 23 total` |
| API Gateway Jest | ✅ 82 passed, 0 failed | 16.0 s | `Tests: 82 passed, 82 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 170 passed (46 node + 124 Vitest), 0 failed | 41.6 s | `node --test: pass 46, fail 0 (0.8s) \| Vitest: 124 passed (124) (40.8s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-03 12:56 Pakistan Standard Time · `b8313fa` (main, 13 uncommitted change(s))

Commit: Module 7 Part 3: accept bare question list for quiz_generate, quiz_questions prompt v2  
Result: **PASS** · total time 621 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 727 passed, 0 failed, 1 skipped, 6 deselected | 285.5 s | `727 passed, 1 skipped, 6 deselected in 285.48s (0:04:45)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 730 deselected | 136.2 s | `2 passed, 730 deselected, 2 xfailed in 136.16s (0:02:16)` |
| CoreServices Jest | ✅ 331 passed, 0 failed | 147.3 s | `Tests: 331 passed, 331 total \| Test Suites: 24 passed, 24 total` |
| API Gateway Jest | ✅ 89 passed, 0 failed | 5.5 s | `Tests: 89 passed, 89 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 170 passed (46 node + 124 Vitest), 0 failed | 15.8 s | `node --test: pass 46, fail 0 (0.3s) \| Vitest: 124 passed (124) (15.4s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-03 13:10 Pakistan Standard Time · `b8313fa` (main, 27 uncommitted change(s))

Commit: Module 7 Part 3: accept bare question list for quiz_generate, quiz_questions prompt v2  
Result: **PASS** · total time 414 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 727 passed, 0 failed, 1 skipped, 6 deselected | 287.0 s | `727 passed, 1 skipped, 6 deselected in 286.99s (0:04:46)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 730 deselected | 13.7 s | `2 passed, 730 deselected, 2 xfailed in 13.72s` |
| CoreServices Jest | ✅ 334 passed, 0 failed | 79.6 s | `Tests: 334 passed, 334 total \| Test Suites: 25 passed, 25 total` |
| API Gateway Jest | ✅ 89 passed, 0 failed | 5.2 s | `Tests: 89 passed, 89 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 171 passed (46 node + 125 Vitest), 0 failed | 14.6 s | `node --test: pass 46, fail 0 (0.3s) \| Vitest: 125 passed (125) (14.3s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-03 13:34 Pakistan Standard Time · `bc13de0` (main, 5 uncommitted change(s))

Commit: Module 7 Part 4a: skill verification API (attempts, scoring, levels, limits); single AI consent v2026-12-03  
Result: **FAIL** · total time 273 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 727 passed, 0 failed, 1 skipped, 6 deselected | 175.3 s | `727 passed, 1 skipped, 6 deselected in 175.33s (0:02:55)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 730 deselected | 9.8 s | `2 passed, 730 deselected, 2 xfailed in 9.75s` |
| CoreServices Jest | ❌ 339 passed, 0 failed | 59.9 s | `Tests: 339 passed, 339 total \| Test Suites: 25 passed, 25 total` |
| API Gateway Jest | ✅ 89 passed, 0 failed | 4.9 s | `Tests: 89 passed, 89 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 171 passed (46 node + 125 Vitest), 0 failed | 14.4 s | `node --test: pass 46, fail 0 (0.2s) \| Vitest: 125 passed (125) (14.2s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-03 13:40 Pakistan Standard Time · `bc13de0` (main, 7 uncommitted change(s))

Commit: Module 7 Part 4a: skill verification API (attempts, scoring, levels, limits); single AI consent v2026-12-03  
Result: **PASS** · total time 263 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 727 passed, 0 failed, 1 skipped, 6 deselected | 170.4 s | `727 passed, 1 skipped, 6 deselected in 170.38s (0:02:50)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 730 deselected | 9.5 s | `2 passed, 730 deselected, 2 xfailed in 9.51s` |
| CoreServices Jest | ✅ 339 passed, 0 failed | 56.2 s | `Tests: 339 passed, 339 total \| Test Suites: 25 passed, 25 total` |
| API Gateway Jest | ✅ 89 passed, 0 failed | 4.7 s | `Tests: 89 passed, 89 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 171 passed (46 node + 125 Vitest), 0 failed | 13.7 s | `node --test: pass 46, fail 0 (0.2s) \| Vitest: 125 passed (125) (13.5s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-03 13:55 Pakistan Standard Time · `c89fa0e` (main, 12 uncommitted change(s))

Commit: Module 7: resume stuck grading after restart (atomic lease); delete learning paths with account  
Result: **PASS** · total time 312 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 734 passed, 0 failed, 1 skipped, 6 deselected | 201.3 s | `734 passed, 1 skipped, 6 deselected in 201.32s (0:03:21)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 737 deselected | 13.5 s | `2 passed, 737 deselected, 2 xfailed in 13.53s` |
| CoreServices Jest | ✅ 348 passed, 0 failed | 65.8 s | `Tests: 348 passed, 348 total \| Test Suites: 26 passed, 26 total` |
| API Gateway Jest | ✅ 89 passed, 0 failed | 4.7 s | `Tests: 89 passed, 89 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 171 passed (46 node + 125 Vitest), 0 failed | 14.2 s | `node --test: pass 46, fail 0 (0.2s) \| Vitest: 125 passed (125) (14.1s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-03 14:40 Pakistan Standard Time · `ee4f21b` (main, 5 uncommitted change(s))

Commit: Module 7 Part 4b: role assessment (batched role questions, readiness score, per-skill breakdown)  
Result: **PASS** · total time 510 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 734 passed, 0 failed, 1 skipped, 7 deselected | 306.3 s | `734 passed, 1 skipped, 7 deselected in 306.34s (0:05:06)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 738 deselected | 36.4 s | `2 passed, 738 deselected, 2 xfailed in 36.40s` |
| CoreServices Jest | ✅ 351 passed, 0 failed | 126.8 s | `Tests: 351 passed, 351 total \| Test Suites: 26 passed, 26 total` |
| API Gateway Jest | ✅ 89 passed, 0 failed | 5.0 s | `Tests: 89 passed, 89 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 171 passed (46 node + 125 Vitest), 0 failed | 15.4 s | `node --test: pass 46, fail 0 (0.2s) \| Vitest: 125 passed (125) (15.2s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-03 15:00 Pakistan Standard Time · `96092d1` (main, 6 uncommitted change(s))

Commit: Module 7 Part 4b: handle unfilled role slots (not_assessed, partial coverage, minimum questions), per-mode answer limits, live role check  
Result: **PASS** · total time 271 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 734 passed, 0 failed, 1 skipped, 7 deselected | 173.1 s | `734 passed, 1 skipped, 7 deselected in 173.10s (0:02:53)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 738 deselected | 9.7 s | `2 passed, 738 deselected, 2 xfailed in 9.66s` |
| CoreServices Jest | ✅ 351 passed, 0 failed | 60.6 s | `Tests: 351 passed, 351 total \| Test Suites: 26 passed, 26 total` |
| API Gateway Jest | ✅ 89 passed, 0 failed | 4.7 s | `Tests: 89 passed, 89 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 192 passed (50 node + 142 Vitest), 0 failed | 14.5 s | `node --test: pass 50, fail 0 (0.2s) \| Vitest: 142 passed (142) (14.3s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-03 15:41 Pakistan Standard Time · `fa96423` (main, 8 uncommitted change(s))

Commit: Module 7 Part 5a: Skill Verification page, skill quiz screen, results, Badge component  
Result: **PASS** · total time 324 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 743 passed, 0 failed, 1 skipped, 7 deselected | 207.9 s | `743 passed, 1 skipped, 7 deselected in 207.88s (0:03:27)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 747 deselected | 14.2 s | `2 passed, 747 deselected, 2 xfailed in 14.17s` |
| CoreServices Jest | ✅ 351 passed, 0 failed | 69.6 s | `Tests: 351 passed, 351 total \| Test Suites: 26 passed, 26 total` |
| API Gateway Jest | ✅ 89 passed, 0 failed | 5.2 s | `Tests: 89 passed, 89 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 192 passed (50 node + 142 Vitest), 0 failed | 15.0 s | `node --test: pass 50, fail 0 (0.3s) \| Vitest: 142 passed (142) (14.8s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-03 16:03 Pakistan Standard Time · `127a0d4` (main, 4 uncommitted change(s))

Commit: Module 7 fix: no cache for quiz generation, per-sub-topic avoid list (prompt v3), fallback ladder, timeout as empty round, generation count logging  
Result: **PASS** · total time 274 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 743 passed, 0 failed, 1 skipped, 7 deselected | 174.4 s | `743 passed, 1 skipped, 7 deselected in 174.36s (0:02:54)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 747 deselected | 10.2 s | `2 passed, 747 deselected, 2 xfailed in 10.21s` |
| CoreServices Jest | ✅ 351 passed, 0 failed | 61.5 s | `Tests: 351 passed, 351 total \| Test Suites: 26 passed, 26 total` |
| API Gateway Jest | ✅ 89 passed, 0 failed | 4.8 s | `Tests: 89 passed, 89 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 202 passed (50 node + 152 Vitest), 0 failed | 15.0 s | `node --test: pass 50, fail 0 (0.2s) \| Vitest: 152 passed (152) (14.7s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-03 16:59 Pakistan Standard Time · `2fe5699` (main, 15 uncommitted change(s))

Commit: Frontend: replace top navbar with grouped collapsible sidebar  
Result: **PASS** · total time 270 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 743 passed, 0 failed, 1 skipped, 7 deselected | 171.7 s | `743 passed, 1 skipped, 7 deselected in 171.67s (0:02:51)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 747 deselected | 9.7 s | `2 passed, 747 deselected, 2 xfailed in 9.68s` |
| CoreServices Jest | ✅ 351 passed, 0 failed | 59.1 s | `Tests: 351 passed, 351 total \| Test Suites: 26 passed, 26 total` |
| API Gateway Jest | ✅ 89 passed, 0 failed | 4.7 s | `Tests: 89 passed, 89 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 216 passed (50 node + 166 Vitest), 0 failed | 15.7 s | `node --test: pass 50, fail 0 (0.2s) \| Vitest: 166 passed (166) (15.4s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-03 21:21 Pakistan Standard Time · `2fe5699` (main, 31 uncommitted change(s))

Commit: Frontend: replace top navbar with grouped collapsible sidebar  
Result: **PASS** · total time 411 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 748 passed, 0 failed, 1 skipped, 7 deselected | 272.3 s | `748 passed, 1 skipped, 7 deselected in 272.34s (0:04:32)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 752 deselected | 14.7 s | `2 passed, 752 deselected, 2 xfailed in 14.72s` |
| CoreServices Jest | ✅ 355 passed, 0 failed | 85.8 s | `Tests: 355 passed, 355 total \| Test Suites: 26 passed, 26 total` |
| API Gateway Jest | ✅ 89 passed, 0 failed | 5.0 s | `Tests: 89 passed, 89 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 220 passed (50 node + 170 Vitest), 0 failed | 18.3 s | `node --test: pass 50, fail 0 (0.3s) \| Vitest: 170 passed (170) (18.0s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-03 21:42 Pakistan Standard Time · `2fe5699` (main, 31 uncommitted change(s))

Commit: Frontend: replace top navbar with grouped collapsible sidebar  
Result: **PASS** · total time 462 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 747 passed, 0 failed, 1 skipped, 7 deselected | 310.0 s | `747 passed, 1 skipped, 7 deselected in 310.04s (0:05:10)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 751 deselected | 22.4 s | `2 passed, 751 deselected, 2 xfailed in 22.45s` |
| CoreServices Jest | ✅ 356 passed, 0 failed | 88.5 s | `Tests: 356 passed, 356 total \| Test Suites: 26 passed, 26 total` |
| API Gateway Jest | ✅ 89 passed, 0 failed | 4.9 s | `Tests: 89 passed, 89 total \| Test Suites: 11 passed, 11 total` |
| Frontend node --test + Vitest | ✅ 221 passed (51 node + 170 Vitest), 0 failed | 17.5 s | `node --test: pass 51, fail 0 (0.3s) \| Vitest: 170 passed (170) (17.2s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-04 22:04 Pakistan Standard Time · `58b0489` (feature/module8-interviewservice, 28 uncommitted change(s))

Commit: fix(interview): per-turn AI time budget, INTERVIEWER_BUSY handling, answers saved first, fallback model, no endless spinner  
Result: **PASS** · total time 517 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 747 passed, 0 failed, 1 skipped, 7 deselected | 234.3 s | `747 passed, 1 skipped, 7 deselected in 234.30s (0:03:54)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 751 deselected | 68.6 s | `2 passed, 751 deselected, 2 xfailed in 68.61s (0:01:08)` |
| InterviewService pytest | ✅ 111 passed, 0 failed, 2 deselected | 36.5 s | `111 passed, 2 deselected in 36.54s` |
| CoreServices Jest | ✅ 365 passed, 0 failed | 113.4 s | `Tests: 365 passed, 365 total \| Test Suites: 27 passed, 27 total` |
| API Gateway Jest | ✅ 97 passed, 0 failed | 6.3 s | `Tests: 97 passed, 97 total \| Test Suites: 12 passed, 12 total` |
| Frontend node --test + Vitest | ✅ 299 passed (69 node + 230 Vitest), 0 failed | 34.8 s | `node --test: pass 69, fail 0 (0.5s) \| Vitest: 230 passed (230) (34.4s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-05 11:24 Pakistan Standard Time · `cd85627` (feature/module9-readiness, 14 uncommitted change(s))

Commit: Merge Module 8: AI Mock Interview (InterviewService)  
Result: **PASS** · total time 399 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 747 passed, 0 failed, 1 skipped, 7 deselected | 195.6 s | `747 passed, 1 skipped, 7 deselected in 195.59s (0:03:15)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 751 deselected | 58.6 s | `2 passed, 751 deselected, 2 xfailed in 58.58s` |
| InterviewService pytest | ✅ 113 passed, 0 failed, 2 deselected | 31.4 s | `113 passed, 2 deselected in 31.40s` |
| CoreServices Jest | ✅ 390 passed, 0 failed | 69.7 s | `Tests: 390 passed, 390 total \| Test Suites: 29 passed, 29 total` |
| API Gateway Jest | ✅ 101 passed, 0 failed | 5.2 s | `Tests: 101 passed, 101 total \| Test Suites: 13 passed, 13 total` |
| Frontend node --test + Vitest | ✅ 299 passed (69 node + 230 Vitest), 0 failed | 20.9 s | `node --test: pass 69, fail 0 (0.4s) \| Vitest: 230 passed (230) (20.6s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-05 15:51 Pakistan Standard Time · `37a379c` (feature/module9-readiness, 5 uncommitted change(s))

Commit: fix(readiness,skills): only held skills count as strengths/proven; removed skills with strong results shown as gaps with Add to my skills  
Result: **FAIL** · total time 690 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ❌ 744 passed, 5 failed, 1 skipped, 7 deselected | 309.9 s | `5 failed, 744 passed, 1 skipped, 7 deselected in 309.95s (0:05:09)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 753 deselected | 53.4 s | `2 passed, 753 deselected, 2 xfailed in 53.35s` |
| InterviewService pytest | ✅ 114 passed, 0 failed, 2 deselected | 52.4 s | `114 passed, 2 deselected in 52.35s` |
| CoreServices Jest | ✅ 402 passed, 0 failed | 209.9 s | `Tests: 402 passed, 402 total \| Test Suites: 30 passed, 30 total` |
| API Gateway Jest | ✅ 101 passed, 0 failed | 5.8 s | `Tests: 101 passed, 101 total \| Test Suites: 13 passed, 13 total` |
| Frontend node --test + Vitest | ✅ 345 passed (69 node + 276 Vitest), 0 failed | 27.8 s | `node --test: pass 69, fail 0 (0.6s) \| Vitest: 276 passed (276) (27.1s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-05 19:46 Pakistan Standard Time · `5d12c7d` (data/curated-groups-v2, clean)

Commit: chore: audit batch 4 - config, dead code, error formats, docs consistency  
Result: **PASS** · total time 354 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 764 passed, 0 failed, 1 skipped, 7 deselected | 168.6 s | `764 passed, 1 skipped, 7 deselected in 168.56s (0:02:48)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 768 deselected | 13.1 s | `2 passed, 768 deselected, 2 xfailed in 13.13s` |
| InterviewService pytest | ✅ 117 passed, 0 failed, 2 deselected | 31.0 s | `117 passed, 2 deselected in 30.99s` |
| CoreServices Jest | ✅ 415 passed, 0 failed | 89.2 s | `Tests: 415 passed, 415 total \| Test Suites: 33 passed, 33 total` |
| API Gateway Jest | ✅ 101 passed, 0 failed | 6.0 s | `Tests: 101 passed, 101 total \| Test Suites: 13 passed, 13 total` |
| Frontend node --test + Vitest | ✅ 353 passed (69 node + 284 Vitest), 0 failed | 32.4 s | `node --test: pass 69, fail 0 (0.5s) \| Vitest: 284 passed (284) (31.9s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-05 21:23 Pakistan Standard Time · `a086216` (feature/module10-admin-complete, 35 uncommitted change(s))

Commit: feat(admin): module 10 batch 1 - metrics, health, profile view, AI usage  
Result: **PASS** · total time 428 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 773 passed, 0 failed, 1 skipped, 7 deselected | 222.4 s | `773 passed, 1 skipped, 7 deselected in 222.36s (0:03:42)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 777 deselected | 16.3 s | `2 passed, 777 deselected, 2 xfailed in 16.28s` |
| InterviewService pytest | ✅ 126 passed, 0 failed, 2 deselected | 36.2 s | `126 passed, 2 deselected in 36.20s` |
| CoreServices Jest | ✅ 432 passed, 0 failed | 99.8 s | `Tests: 432 passed, 432 total \| Test Suites: 35 passed, 35 total` |
| API Gateway Jest | ✅ 101 passed, 0 failed | 6.3 s | `Tests: 101 passed, 101 total \| Test Suites: 13 passed, 13 total` |
| Frontend node --test + Vitest | ✅ 374 passed (69 node + 305 Vitest), 0 failed | 33.2 s | `node --test: pass 69, fail 0 (0.5s) \| Vitest: 305 passed (305) (32.6s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-05 21:53 Pakistan Standard Time · `b4ad91f` (feature/module10-admin-complete, 25 uncommitted change(s))

Commit: feat(admin): module 10 batch 2 - safe configuration page  
Result: **PASS** · total time 442 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 773 passed, 0 failed, 1 skipped, 7 deselected | 209.8 s | `773 passed, 1 skipped, 7 deselected in 209.80s (0:03:29)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 777 deselected | 19.0 s | `2 passed, 777 deselected, 2 xfailed in 19.04s` |
| InterviewService pytest | ✅ 134 passed, 0 failed, 2 deselected | 44.3 s | `134 passed, 2 deselected in 44.33s` |
| CoreServices Jest | ✅ 439 passed, 0 failed | 109.1 s | `Tests: 439 passed, 439 total \| Test Suites: 36 passed, 36 total` |
| API Gateway Jest | ✅ 101 passed, 0 failed | 6.7 s | `Tests: 101 passed, 101 total \| Test Suites: 13 passed, 13 total` |
| Frontend node --test + Vitest | ✅ 380 passed (69 node + 311 Vitest), 0 failed | 37.2 s | `node --test: pass 69, fail 0 (0.6s) \| Vitest: 311 passed (311) (36.6s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-05 22:29 Pakistan Standard Time · `177c515` (feature/module10-admin-complete, 8 uncommitted change(s))

Commit: feat(admin): module 10 batch 3 - interview sessions admin  
Result: **PASS** · total time 709 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 773 passed, 0 failed, 1 skipped, 7 deselected | 390.7 s | `773 passed, 1 skipped, 7 deselected in 390.73s (0:06:30)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 777 deselected | 41.5 s | `2 passed, 777 deselected, 2 xfailed in 41.45s` |
| InterviewService pytest | ✅ 134 passed, 0 failed, 2 deselected | 70.7 s | `134 passed, 2 deselected in 70.66s (0:01:10)` |
| CoreServices Jest | ✅ 439 passed, 0 failed | 137.6 s | `Tests: 439 passed, 439 total \| Test Suites: 36 passed, 36 total` |
| API Gateway Jest | ✅ 101 passed, 0 failed | 6.0 s | `Tests: 101 passed, 101 total \| Test Suites: 13 passed, 13 total` |
| Frontend node --test + Vitest | ✅ 388 passed (74 node + 314 Vitest), 0 failed | 27.7 s | `node --test: pass 74, fail 0 (0.6s) \| Vitest: 314 passed (314) (27.1s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-06 09:55 Pakistan Standard Time · `341d600` (feature/module10-admin-complete, 6 uncommitted change(s))

Commit: fix(admin): live module status and quick actions  
Result: **PASS** · total time 476 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 773 passed, 0 failed, 1 skipped, 7 deselected | 212.1 s | `773 passed, 1 skipped, 7 deselected in 212.13s (0:03:32)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 777 deselected | 19.9 s | `2 passed, 777 deselected, 2 xfailed in 19.94s` |
| InterviewService pytest | ✅ 134 passed, 0 failed, 2 deselected | 50.4 s | `134 passed, 2 deselected in 50.43s` |
| CoreServices Jest | ✅ 440 passed, 0 failed | 132.9 s | `Tests: 440 passed, 440 total \| Test Suites: 36 passed, 36 total` |
| API Gateway Jest | ✅ 101 passed, 0 failed | 6.9 s | `Tests: 101 passed, 101 total \| Test Suites: 13 passed, 13 total` |
| Frontend node --test + Vitest | ✅ 388 passed (74 node + 314 Vitest), 0 failed | 38.2 s | `node --test: pass 74, fail 0 (0.5s) \| Vitest: 314 passed (314) (37.7s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-06 10:12 Pakistan Standard Time · `acc37bb` (feature/module10-admin-complete, 3 uncommitted change(s))

Commit: style(admin): scroll only the sidebar nav list  
Result: **FAIL** · total time 457 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 773 passed, 0 failed, 1 skipped, 7 deselected | 214.0 s | `773 passed, 1 skipped, 7 deselected in 214.02s (0:03:34)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 777 deselected | 20.7 s | `2 passed, 777 deselected, 2 xfailed in 20.69s` |
| InterviewService pytest | ✅ 134 passed, 0 failed, 2 deselected | 43.4 s | `134 passed, 2 deselected in 43.36s` |
| CoreServices Jest | ❌ 422 passed, 18 failed | 114.4 s | `Tests: 18 failed, 422 passed, 440 total \| Test Suites: 1 failed, 35 passed, 36 total` |
| API Gateway Jest | ✅ 101 passed, 0 failed | 8.3 s | `Tests: 101 passed, 101 total \| Test Suites: 13 passed, 13 total` |
| Frontend node --test + Vitest | ✅ 393 passed (74 node + 319 Vitest), 0 failed | 39.8 s | `node --test: pass 74, fail 0 (1.1s) \| Vitest: 319 passed (319) (38.7s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-06 10:26 Pakistan Standard Time · `2498558` (feature/module10-admin-complete, 1 uncommitted change(s))

Commit: feat(admin): resizable sidebar  
Result: **PASS** · total time 450 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 773 passed, 0 failed, 1 skipped, 7 deselected | 218.8 s | `773 passed, 1 skipped, 7 deselected in 218.79s (0:03:38)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 777 deselected | 18.4 s | `2 passed, 777 deselected, 2 xfailed in 18.39s` |
| InterviewService pytest | ✅ 134 passed, 0 failed, 2 deselected | 47.1 s | `134 passed, 2 deselected in 47.12s` |
| CoreServices Jest | ✅ 440 passed, 0 failed | 104.0 s | `Tests: 440 passed, 440 total \| Test Suites: 36 passed, 36 total` |
| API Gateway Jest | ✅ 101 passed, 0 failed | 6.4 s | `Tests: 101 passed, 101 total \| Test Suites: 13 passed, 13 total` |
| Frontend node --test + Vitest | ✅ 393 passed (74 node + 319 Vitest), 0 failed | 40.0 s | `node --test: pass 74, fail 0 (0.5s) \| Vitest: 319 passed (319) (39.5s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-06 11:11 Pakistan Standard Time · `ae5bcc7` (feature/email-verification, 25 uncommitted change(s))

Commit: Merge Module 10: admin metrics, health, AI usage, configuration, interviews  
Result: **PASS** · total time 759 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 773 passed, 0 failed, 1 skipped, 7 deselected | 292.8 s | `773 passed, 1 skipped, 7 deselected in 292.82s (0:04:52)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 777 deselected | 22.1 s | `2 passed, 777 deselected, 2 xfailed in 22.10s` |
| InterviewService pytest | ✅ 134 passed, 0 failed, 2 deselected | 73.7 s | `134 passed, 2 deselected in 73.67s (0:01:13)` |
| CoreServices Jest | ✅ 464 passed, 0 failed | 297.2 s | `Tests: 464 passed, 464 total \| Test Suites: 37 passed, 37 total` |
| API Gateway Jest | ✅ 102 passed, 0 failed | 5.9 s | `Tests: 102 passed, 102 total \| Test Suites: 13 passed, 13 total` |
| Frontend node --test + Vitest | ✅ 393 passed (74 node + 319 Vitest), 0 failed | 35.0 s | `node --test: pass 74, fail 0 (0.6s) \| Vitest: 319 passed (319) (34.4s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-06 11:55 Pakistan Standard Time · `93d2a21` (feature/email-verification, 26 uncommitted change(s))

Commit: feat(auth): email verification backend  
Result: **PASS** · total time 867 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 773 passed, 0 failed, 1 skipped, 7 deselected | 429.9 s | `773 passed, 1 skipped, 7 deselected in 429.92s (0:07:09)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 777 deselected | 52.5 s | `2 passed, 777 deselected, 2 xfailed in 52.45s` |
| InterviewService pytest | ✅ 134 passed, 0 failed, 2 deselected | 71.7 s | `134 passed, 2 deselected in 71.70s (0:01:11)` |
| CoreServices Jest | ✅ 467 passed, 0 failed | 235.3 s | `Tests: 467 passed, 467 total \| Test Suites: 38 passed, 38 total` |
| API Gateway Jest | ✅ 102 passed, 0 failed | 5.8 s | `Tests: 102 passed, 102 total \| Test Suites: 13 passed, 13 total` |
| Frontend node --test + Vitest | ✅ 422 passed (79 node + 343 Vitest), 0 failed | 39.1 s | `node --test: pass 79, fail 0 (0.6s) \| Vitest: 343 passed (343) (38.5s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-06 12:31 Pakistan Standard Time · `d9f0610` (chore/branding-and-cv-names, 9 uncommitted change(s))

Commit: Merge email verification: signup codes, email change, admin verification  
Result: **PASS** · total time 468 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 773 passed, 0 failed, 1 skipped, 7 deselected | 224.8 s | `773 passed, 1 skipped, 7 deselected in 224.79s (0:03:44)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 777 deselected | 21.6 s | `2 passed, 777 deselected, 2 xfailed in 21.55s` |
| InterviewService pytest | ✅ 134 passed, 0 failed, 2 deselected | 43.0 s | `134 passed, 2 deselected in 42.96s` |
| CoreServices Jest | ✅ 467 passed, 0 failed | 118.8 s | `Tests: 467 passed, 467 total \| Test Suites: 38 passed, 38 total` |
| API Gateway Jest | ✅ 102 passed, 0 failed | 5.8 s | `Tests: 102 passed, 102 total \| Test Suites: 13 passed, 13 total` |
| Frontend node --test + Vitest | ✅ 429 passed (85 node + 344 Vitest), 0 failed | 34.0 s | `node --test: pass 85, fail 0 (0.6s) \| Vitest: 344 passed (344) (33.4s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-06 12:57 Pakistan Standard Time · `a63e017` (chore/cv-status-labels, 10 uncommitted change(s))

Commit: Merge README update  
Result: **PASS** · total time 481 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 773 passed, 0 failed, 1 skipped, 7 deselected | 223.6 s | `773 passed, 1 skipped, 7 deselected in 223.62s (0:03:43)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 777 deselected | 17.1 s | `2 passed, 777 deselected, 2 xfailed in 17.05s` |
| InterviewService pytest | ✅ 134 passed, 0 failed, 2 deselected | 49.5 s | `134 passed, 2 deselected in 49.48s` |
| CoreServices Jest | ✅ 467 passed, 0 failed | 133.2 s | `Tests: 467 passed, 467 total \| Test Suites: 38 passed, 38 total` |
| API Gateway Jest | ✅ 102 passed, 0 failed | 5.6 s | `Tests: 102 passed, 102 total \| Test Suites: 13 passed, 13 total` |
| Frontend node --test + Vitest | ✅ 433 passed (85 node + 348 Vitest), 0 failed | 34.6 s | `node --test: pass 85, fail 0 (0.7s) \| Vitest: 348 passed (348) (34.0s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-06 14:38 Pakistan Standard Time · `a7c9bcb` (chore/remove-interview-difficulty, 24 uncommitted change(s))

Commit: docs: viva feature trace  
Result: **PASS** · total time 542 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 773 passed, 0 failed, 1 skipped, 7 deselected | 237.8 s | `773 passed, 1 skipped, 7 deselected in 237.78s (0:03:57)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 777 deselected | 70.7 s | `2 passed, 777 deselected, 2 xfailed in 70.70s (0:01:10)` |
| InterviewService pytest | ✅ 137 passed, 0 failed, 2 deselected | 45.2 s | `137 passed, 2 deselected in 45.22s` |
| CoreServices Jest | ✅ 467 passed, 0 failed | 105.3 s | `Tests: 467 passed, 467 total \| Test Suites: 38 passed, 38 total` |
| API Gateway Jest | ✅ 102 passed, 0 failed | 6.9 s | `Tests: 102 passed, 102 total \| Test Suites: 13 passed, 13 total` |
| Frontend node --test + Vitest | ✅ 433 passed (85 node + 348 Vitest), 0 failed | 40.1 s | `node --test: pass 85, fail 0 (0.5s) \| Vitest: 348 passed (348) (39.5s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).

## 2026-12-07 08:03 Pakistan Standard Time · `bd60711` (feature/interview-paste-flag, 12 uncommitted change(s))

Commit: test(interview): drop difficulty from live tests  
Result: **PASS** · total time 990 s

| Suite | Result | Duration | Summary line |
|---|---|---|---|
| AIServices pytest | ✅ 773 passed, 0 failed, 1 skipped, 7 deselected | 399.1 s | `773 passed, 1 skipped, 7 deselected in 399.12s (0:06:39)` |
| AIServices pytest -m slow (real model) | ✅ 2 passed, 0 failed, 2 xfailed, 777 deselected | 120.0 s | `2 passed, 777 deselected, 2 xfailed in 119.99s (0:01:59)` |
| InterviewService pytest | ✅ 141 passed, 0 failed, 2 deselected | 68.9 s | `141 passed, 2 deselected in 68.92s (0:01:08)` |
| CoreServices Jest | ✅ 467 passed, 0 failed | 277.0 s | `Tests: 467 passed, 467 total \| Test Suites: 38 passed, 38 total` |
| API Gateway Jest | ✅ 102 passed, 0 failed | 14.2 s | `Tests: 102 passed, 102 total \| Test Suites: 13 passed, 13 total` |
| Frontend node --test + Vitest | ✅ 435 passed (85 node + 350 Vitest), 0 failed | 65.6 s | `node --test: pass 85, fail 0 (1.1s) \| Vitest: 350 passed (350) (64.5s)` |

Environment: Windows 11 (10.0.26300); Python 3.14.4; Node v24.11.1; MongoDB 8.2.5; torch 2.14.1+cpu, sentence-transformers 6.1.0, faiss-cpu 1.15.1; embedding model `BAAI/bge-small-en-v1.5` (description text, related threshold 0.73).
