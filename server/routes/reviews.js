const express = require('express');
const crypto = require('crypto');
const pool = require('../config/db');
const requireAuth = require('../middleware/auth');
const { sendReviewRequestEmail } = require('../utils/mailer');

const router = express.Router();

function maskName(fullName = '') {
  const parts = String(fullName).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Vendég';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[1][0].toUpperCase()}.`;
}

router.post('/admin/request/:bookingId', requireAuth, async (req, res) => {
  try {
    const bookingId = Number(req.params.bookingId);
    if (!Number.isInteger(bookingId)) {
      return res.status(400).json({ message: 'Érvénytelen foglalás azonosító.' });
    }

    const bookingRes = await pool.query(
      `SELECT b.id, b.customer_name, b.customer_email, b.status,
              s.name AS service_name, sp.name AS specialist_name
       FROM bookings b
       LEFT JOIN services s ON s.id = b.service_id
       LEFT JOIN specialists sp ON sp.id = b.specialist_id
       WHERE b.id = $1`,
      [bookingId]
    );

    if (bookingRes.rows.length === 0) {
      return res.status(404).json({ message: 'A foglalás nem található.' });
    }

    const booking = bookingRes.rows[0];
    if (booking.status === 'cancelled') {
      return res.status(400).json({ message: 'Lemondott foglaláshoz nem küldhető értékelési link.' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

    const existing = await pool.query(
      `SELECT id, submitted_at FROM reviews WHERE booking_id = $1`,
      [bookingId]
    );

    if (existing.rows.length > 0 && existing.rows[0].submitted_at) {
      return res.status(409).json({ message: 'Ehhez a foglaláshoz már érkezett vélemény.' });
    }

    if (existing.rows.length > 0) {
      await pool.query(
        `UPDATE reviews SET review_token = $1, token_expires_at = $2 WHERE booking_id = $3`,
        [token, expiresAt, bookingId]
      );
    } else {
      await pool.query(
        `INSERT INTO reviews (booking_id, review_token, token_expires_at, author_display)
         VALUES ($1, $2, $3, $4)`,
        [bookingId, token, expiresAt, maskName(booking.customer_name)]
      );
    }

    await sendReviewRequestEmail({
      to: booking.customer_email,
      customerName: booking.customer_name,
      serviceName: booking.service_name,
      token,
    });

    res.json({ message: 'Visszajelzési e-mail elküldve.' });
  } catch (err) {
    console.error('Review request error:', err);
    res.status(500).json({ message: 'Szerverhiba a visszajelzési kérés küldésekor.' });
  }
});

router.get('/by-token/:token', async (req, res) => {
  try {
    const { token } = req.params;
    const result = await pool.query(
      `SELECT r.submitted_at, r.token_expires_at,
              s.name AS service_name, sp.name AS specialist_name
       FROM reviews r
       JOIN bookings b ON b.id = r.booking_id
       LEFT JOIN services s ON s.id = b.service_id
       LEFT JOIN specialists sp ON sp.id = b.specialist_id
       WHERE r.review_token = $1`,
      [token]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Érvénytelen értékelési link.' });
    }

    const row = result.rows[0];
    if (row.submitted_at) {
      return res.status(409).json({ message: 'Ezzel a linkkel már elküldtél egy értékelést.' });
    }
    if (new Date(row.token_expires_at) < new Date()) {
      return res.status(410).json({ message: 'Az értékelési link lejárt.' });
    }

    res.json({
      serviceName: row.service_name,
      specialistName: row.specialist_name,
    });
  } catch (err) {
    console.error('Review token check error:', err);
    res.status(500).json({ message: 'Szerverhiba.' });
  }
});

router.post('/by-token/:token', async (req, res) => {
  try {
    const { token } = req.params;
    const rating = Number(req.body.rating);
    const comment = String(req.body.comment || '').trim();

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ message: 'Kérlek válassz 1 és 5 közötti értékelést.' });
    }
    if (comment.length > 1000) {
      return res.status(400).json({ message: 'A vélemény legfeljebb 1000 karakter lehet.' });
    }

    const updateRes = await pool.query(
      `UPDATE reviews
       SET rating = $1,
           comment = $2,
           status = 'pending',
           submitted_at = NOW()
       WHERE review_token = $3
         AND submitted_at IS NULL
         AND token_expires_at > NOW()
       RETURNING id`,
      [rating, comment, token]
    );

    if (updateRes.rows.length === 0) {
      return res.status(400).json({ message: 'A link érvénytelen, lejárt, vagy már felhasználták.' });
    }

    res.json({ message: 'Köszönjük a visszajelzést! Jóváhagyás után megjelenik az oldalon.' });
  } catch (err) {
    console.error('Review submit error:', err);
    res.status(500).json({ message: 'Szerverhiba a vélemény mentésekor.' });
  }
});

router.get('/', async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT r.id, r.rating, r.comment, r.author_display, r.approved_at,
              s.name AS service_name, sp.name AS specialist_name
       FROM reviews r
       JOIN bookings b ON b.id = r.booking_id
       LEFT JOIN services s ON s.id = b.service_id
       LEFT JOIN specialists sp ON sp.id = b.specialist_id
       WHERE r.status = 'approved'
       ORDER BY r.approved_at DESC NULLS LAST
       LIMIT 50`
    );
    res.json(result.rows);
  } catch (err) {
    console.error('Public reviews fetch error:', err);
    res.status(500).json({ message: 'Nem sikerült betölteni a véleményeket.' });
  }
});

router.get('/admin/list', requireAuth, async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT r.id, r.rating, r.comment, r.author_display, r.status,
              r.submitted_at, r.approved_at,
              s.name AS service_name, sp.name AS specialist_name
       FROM reviews r
       JOIN bookings b ON b.id = r.booking_id
       LEFT JOIN services s ON s.id = b.service_id
       LEFT JOIN specialists sp ON sp.id = b.specialist_id
       WHERE r.submitted_at IS NOT NULL
       ORDER BY r.submitted_at DESC`
    );
    res.json(result.rows);
  } catch (err) {
    console.error('Admin reviews list error:', err);
    res.status(500).json({ message: 'Szerverhiba.' });
  }
});

router.patch('/admin/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status } = req.body;
    if (!Number.isInteger(id) || !['approved', 'rejected', 'pending'].includes(status)) {
      return res.status(400).json({ message: 'Érvénytelen státusz.' });
    }

    const result = await pool.query(
      `UPDATE reviews
       SET status = $1::varchar,
           approved_at = CASE WHEN $1::varchar = 'approved' THEN NOW() ELSE NULL END
       WHERE id = $2
       RETURNING id, status, approved_at`,
      [status, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Vélemény nem található.' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error('Admin review update error:', err);
    res.status(500).json({ message: 'Szerverhiba.' });
  }
});

module.exports = router;