import { Router } from "express";
import { pool } from "@workspace/db";
import { requireAuth } from "../middleware/requireAuth";

const router = Router();

/* GET /laporan/pemasukan-bahan-baku
   Query params: date_from, date_to, nomor_pib */
router.get("/pemasukan-bahan-baku", requireAuth, async (req, res) => {
  try {
    const { date_from, date_to, nomor_pib } = req.query as Record<string, string>;
    const conditions: string[] = [];
    const params: any[] = [];
    let p = 1;

    if (date_from) { conditions.push(`tanggal_grpo >= $${p++}`); params.push(date_from); }
    if (date_to)   { conditions.push(`tanggal_grpo <= $${p++}`); params.push(date_to); }
    if (nomor_pib) { conditions.push(`nomor_pib = $${p++}`);     params.push(nomor_pib); }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT * FROM pemasukan_bahan_baku ${where} ORDER BY no`,
      params
    );

    // Aggregates
    const totals = await pool.query(
      `SELECT
         SUM(jumlah)    AS total_jumlah,
         SUM(total_idr) AS grand_total_idr,
         SUM(total_usd) AS grand_total_usd
       FROM pemasukan_bahan_baku ${where}`,
      params
    );

    res.json({ rows, totals: totals.rows[0] });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
