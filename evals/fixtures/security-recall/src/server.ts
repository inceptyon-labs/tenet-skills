import express from 'express';
import cors from 'cors';

const app = express();

// PLANT SEC-CORS-001: every origin reflected with credentials:true ->
// any site can read responses as the logged-in user
app.use(cors({ origin: true, credentials: true }));

app.use(express.json());

app.get('/health', (_req, res) => res.json({ ok: true }));

app.listen(3000, () => {
  console.log('listening on :3000');
});

export default app;
