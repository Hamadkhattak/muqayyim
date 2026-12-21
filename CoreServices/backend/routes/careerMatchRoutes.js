import express from 'express';
import { getMatch, listMatches } from '../controllers/careerMatchController.js';
import { listTargets, removeTarget, selectTarget } from '../controllers/targetRoleController.js';
import authMiddleware from '../middleware/auth.js';

// Module 5 — Semantic Career Matching (the signed-in user's own matches only)
const router = express.Router();
router.use(authMiddleware);

router.get('/', listMatches);
// Module 7: selected careers (declared before '/:professionId')
router.get('/targets', listTargets);
router.post('/targets', selectTarget);
router.delete('/targets/:professionId', removeTarget);
router.get('/:professionId', getMatch);

export default router;
