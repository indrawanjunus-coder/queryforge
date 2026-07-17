import { Router } from "express";
import { pool } from "@workspace/db";
import { requireAuth, requireRole } from "../middleware/requireAuth";

const router = Router();

// GET /users – list all users with their role (admin + manager)
router.get("/", requireAuth, requireRole("Admin", "Manager"), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT u.id, u.name, u.username, u.role_id, r.role, u.created_date, u.updated_date
       FROM users u JOIN roles r ON u.role_id = r.id
       ORDER BY u.name`
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

export default router;
