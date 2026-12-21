import http from 'http';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { connectTestDb, dropTestDb } from './helpers.js';
import './authMocks.js';

// Audit 2026-12-05 M5: the admin health check reaches AIServices through AI_SERVICE_URL (the variable every other
// Core client uses); CV_SERVICE_URL is only the older fallback.

const { default: app } = await import('../app.js');
const { default: User } = await import('../backend/models/User.js');

const ai = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ status: 'healthy' }));
});
let admin;

beforeAll(async () => {
  await new Promise((r) => ai.listen(0, r));
  await connectTestDb();
  admin = await User.create({ name: 'Admin Health', email: 'health-admin@example.com', password: 'admin1234', role: 'Admin' });
});
afterAll(async () => {
  ai.closeAllConnections();
  await new Promise((r) => ai.close(r));
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:9';
  delete process.env.CV_SERVICE_URL;
  await dropTestDb();
});

test('the AI health check uses AI_SERVICE_URL (CV_SERVICE_URL only as a fallback)', async () => {
  const token = jwt.sign({ userId: String(admin._id), id: String(admin._id), role: 'Admin' }, process.env.JWT_SECRET);
  process.env.AI_SERVICE_URL = `http://localhost:${ai.address().port}`;
  process.env.CV_SERVICE_URL = 'http://127.0.0.1:9';
  const res = await request(app).get('/api/admin/system/health').set('Authorization', `Bearer ${token}`);
  expect([200, 207]).toContain(res.status);
  expect(res.body.services.aiService.url).toBe(`http://localhost:${ai.address().port}`);
  expect(res.body.services.aiService.status).toBe('healthy'); // reached the stub, not the old variable's address
});
