import { Router } from "express";
import bcrypt from "bcryptjs";
import { pool } from "@workspace/db";
import { logActivity } from "../lib/activityLogger";

const router = Router();

// GET /auth/me
router.get("/me", (req, res) => {
  if (!req.session?.userId) { res.status(401).json({ error: "Not authenticated" }); return; }
  res.json({
    id: req.session.userId, name: req.session.userName,
    username: req.session.username, role: req.session.userRole,
  });
});

// POST /auth/login
router.post("/login", async (req, res) => {
  const { username, password } = req.body ?? {};
  if (!username || !password) { res.status(400).json({ error: "Username dan password wajib diisi" }); return; }
  try {
    const result = await pool.query<{
      id: number; name: string; username: string;
      password_hash: string; role: string; role_id: number;
    }>(
      `SELECT u.id, u.name, u.username, u.password_hash, r.role, u.role_id
       FROM users u JOIN roles r ON u.role_id = r.id WHERE u.username = $1`,
      [username]
    );
    const user = result.rows[0];
    if (!user || !user.password_hash) {
      await logActivity({ req, action: "LOGIN_FAILED", category: "auth", details: { username }, entityType: "auth" });
      res.status(401).json({ error: "Username atau password salah" }); return;
    }
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      await logActivity({ req, action: "LOGIN_FAILED", category: "auth", details: { username }, entityType: "auth" });
      res.status(401).json({ error: "Username atau password salah" }); return;
    }
    req.session.userId   = user.id;
    req.session.userName = user.name;
    req.session.username = user.username;
    req.session.userRole = user.role;
    await logActivity({ req, userId: user.id, userName: user.name, action: "LOGIN", category: "auth", entityType: "auth" });
    res.json({ user: { id: user.id, name: user.name, username: user.username, role: user.role, roleId: user.role_id } });
  } catch (err) { console.error(err); res.status(500).json({ error: "Server error" }); }
});

// POST /auth/logout
router.post("/logout", async (req, res) => {
  await logActivity({ req, action: "LOGOUT", category: "auth", entityType: "auth" });
  req.session.destroy(() => { res.clearCookie("connect.sid"); res.json({ ok: true }); });
});

export default router;
