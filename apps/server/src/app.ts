import express from 'express';

export const app = express();

// Contract (PLAN §3): the body is exactly this, with no extra fields.
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});
