const crypto = require('crypto');
const express = require('express');
const pool = require('../config/db');
const authenticateToken = require('../middleware/auth');
const { sendBookingEmails, sendCancellationEmail } = require('../utils/mailer');

const router = express.Router();
const TIME_ZONE = 'Europe/Budapest';

function getBudapestDateAndMinutes(dateObj) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIME_ZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    }).formatToParts(dateObj);

    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    const hour = Number(map.hour === '24' ? '0' : map.hour);
    const minute = Number(map.minute);

    return {
        dateStr: `${map.year}-${map.month}-${map.day}`,
        minutes: hour * 60 + minute
    };
}

function getBudapestDayUtcRange(dateStr) {
    const start = new Date(`${dateStr}T00:00:00.000Z`);
    start.setUTCDate(start.getUTCDate() - 1);

    const end = new Date(`${dateStr}T23:59:59.999Z`);
    end.setUTCDate(end.getUTCDate() + 1);

    return {
        dayStart: start.toISOString(),
        dayEnd: end.toISOString()
    };
}

function isWithinAnyShift(shifts, startDate, endDate) {
    const startBp = getBudapestDateAndMinutes(startDate);
    const endBp = getBudapestDateAndMinutes(endDate);

    if (startBp.dateStr !== endBp.dateStr) {
        return false;
    }

    return shifts.some((sh) => {
        const shiftStartMin = Number(sh.start_hour) * 60;
        const shiftEndMin = Number(sh.end_hour) * 60;
        return startBp.minutes >= shiftStartMin && endBp.minutes <= shiftEndMin;
    });
}

router.get('/init-data', async (req, res) => {
    try {
        const specialists = await pool.query(`
            SELECT id, name, category
            FROM specialists
            WHERE is_active = TRUE
            ORDER BY id
        `);

        const services = await pool.query(`
            SELECT
                srv.id,
                srv.category,
                srv.name,
                srv.price_text,
                srv.duration_minutes,
                ss.specialist_id
            FROM specialist_services ss
            JOIN services srv ON srv.id = ss.service_id
            JOIN specialists sp ON sp.id = ss.specialist_id
            WHERE sp.is_active = TRUE
            ORDER BY ss.specialist_id, srv.id
        `);

        res.json({
            specialists: specialists.rows,
            services: services.rows
        });
    } catch (err) {
        console.error('Init data hiba:', err);
        res.status(500).json({
            message: 'Nem sikerült betölteni a szalon adatait.'
        });
    }
});

router.get('/available-slots', async (req, res) => {
    const { specialistId, date } = req.query;

    if (!specialistId || !date) {
        return res.status(400).json({ message: 'Hiányzó szakember vagy dátum paraméter.' });
    }

    try {
        const shiftRes = await pool.query(
            `SELECT start_hour, end_hour
             FROM specialist_shifts
             WHERE specialist_id = $1 AND work_date = $2
             ORDER BY start_hour ASC, end_hour ASC`,
            [specialistId, date]
        );

        if (shiftRes.rows.length === 0) {
            return res.json({ isOpen: false, shifts: [], slots: [], busySlots: [] });
        }

        const { dayStart, dayEnd } = getBudapestDayUtcRange(date);

        const busyRes = await pool.query(
            `SELECT start_time, end_time
             FROM bookings
             WHERE specialist_id = $1
               AND status != 'cancelled'
               AND start_time >= $2
               AND start_time <= $3`,
            [specialistId, dayStart, dayEnd]
        );

        const filteredBusy = busyRes.rows.filter((b) => {
            const bStart = getBudapestDateAndMinutes(new Date(b.start_time));
            return bStart.dateStr === date;
        });

        const firstShift = shiftRes.rows[0];

        res.json({
            isOpen: true,
            startHour: firstShift.start_hour,
            endHour: firstShift.end_hour,
            shifts: shiftRes.rows,
            busySlots: filteredBusy
        });
    } catch (err) {
        console.error('Available slots hiba:', err);
        res.status(500).json({ message: 'Hiba az időpontok lekérdezésekor.' });
    }
});

router.post('/', async (req, res) => {
    const { specialistId, serviceId, customerName, customerPhone, customerEmail, startTime, notes } = req.body;

    if (!specialistId || !serviceId || !customerName || !customerPhone || !startTime) {
        return res.status(400).json({ message: 'Minden kötelező mezőt ki kell tölteni!' });
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const serviceRes = await client.query(`
            SELECT srv.name, srv.duration_minutes
            FROM services srv
            JOIN specialist_services ss ON ss.service_id = srv.id
            JOIN specialists sp ON sp.id = ss.specialist_id
            WHERE srv.id = $1
              AND ss.specialist_id = $2
              AND sp.is_active = TRUE
        `, [serviceId, specialistId]);

        if (serviceRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(400).json({
                message: 'Ez a szolgáltatás a kiválasztott szakembernél nem foglalható.'
            });
        }

        const serviceName = serviceRes.rows[0].name;
        const durationMinutes = Number(serviceRes.rows[0].duration_minutes);
        const start = new Date(startTime);

        if (Number.isNaN(start.getTime())) {
            await client.query('ROLLBACK');
            return res.status(400).json({ message: 'Érvénytelen kezdési időpont.' });
        }

        const end = new Date(start.getTime() + durationMinutes * 60000);
        const { dateStr: dateOnly } = getBudapestDateAndMinutes(start);
        const cancelToken = crypto.randomBytes(24).toString('hex');

        const shiftCheck = await client.query(
            `SELECT start_hour, end_hour
             FROM specialist_shifts
             WHERE specialist_id = $1 AND work_date = $2
             ORDER BY start_hour ASC`,
            [specialistId, dateOnly]
        );

        if (shiftCheck.rows.length === 0 || !isWithinAnyShift(shiftCheck.rows, start, end)) {
            await client.query('ROLLBACK');
            return res.status(400).json({
                message: 'A választott időpont vagy szolgáltatáshossz nem fér bele a szakember nyitott műszakaiba ezen a napon.'
            });
        }

        const overlapCheck = await client.query(
            `SELECT id FROM bookings
             WHERE specialist_id = $1
               AND status != 'cancelled'
               AND (start_time < $3 AND end_time > $2)
             FOR UPDATE`,
            [specialistId, start.toISOString(), end.toISOString()]
        );

        if (overlapCheck.rows.length > 0) {
            await client.query('ROLLBACK');
            return res.status(409).json({ message: 'Sajnos ez az időpont időközben foglalt lett. Válassz másikat!' });
        }

        const insertRes = await client.query(
            `INSERT INTO bookings (specialist_id, service_id, customer_name, customer_phone, customer_email, start_time, end_time, notes, cancel_token)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             RETURNING *`,
            [
                specialistId,
                serviceId,
                customerName.trim(),
                customerPhone.trim(),
                customerEmail?.trim() || '',
                start.toISOString(),
                end.toISOString(),
                notes || '',
                cancelToken
            ]
        );

        const specInfo = await client.query(
            `SELECT s.name AS specialist_name, u.email AS specialist_email
             FROM specialists s
             LEFT JOIN users u ON u.specialist_id = s.id
             WHERE s.id = $1
             LIMIT 1`,
            [specialistId]
        );

        await client.query('COMMIT');

        const specialistName = specInfo.rows[0]?.specialist_name || 'Szakember';
        const specialistEmail = specInfo.rows[0]?.specialist_email || null;

        sendBookingEmails({
            customerName: customerName.trim(),
            customerEmail: customerEmail?.trim() || '',
            customerPhone: customerPhone.trim(),
            specialistName,
            specialistEmail,
            serviceName,
            startTime: start.toISOString(),
            endTime: end.toISOString(),
            notes: notes || '',
            cancelToken
        }).catch(mailErr => console.error('E-mail értesítő hiba:', mailErr));

        res.status(201).json({
            message: 'Időpont sikeresen lefoglalva!',
            booking: insertRes.rows[0],
            details: {
                specialistName,
                serviceName,
                startTime: start.toISOString(),
                endTime: end.toISOString()
            }
        });

    } catch (err) {
        try {
            await client.query('ROLLBACK');
        } catch (_) {}
        console.error('Foglalás mentési hiba:', err);
        res.status(500).json({ message: 'Szerverhiba a foglalás mentésekor.' });
    } finally {
        client.release();
    }
});

router.post('/cancel-by-token/:token', async (req, res) => {
    const { token } = req.params;

    try {
        const bookingInfo = await pool.query(
            `SELECT b.id, b.customer_name, b.customer_email, b.start_time, b.status,
                    s.name AS specialist_name, srv.name AS service_name,
                    u.email AS specialist_email
             FROM bookings b
             JOIN specialists s ON b.specialist_id = s.id
             LEFT JOIN services srv ON b.service_id = srv.id
             LEFT JOIN users u ON u.specialist_id = s.id
             WHERE b.cancel_token = $1
             LIMIT 1`,
            [token]
        );

        if (bookingInfo.rows.length === 0) {
            return res.status(404).json({ message: 'Érvénytelen vagy már felhasznált lemondó link.' });
        }

        const info = bookingInfo.rows[0];
        if (info.status === 'cancelled') {
            return res.status(400).json({ message: 'Ez az időpont már korábban lemondásra került.' });
        }

        await pool.query(`UPDATE bookings SET status = 'cancelled', cancel_token = NULL WHERE id = $1`, [info.id]);

        sendCancellationEmail({
            customerName: info.customer_name,
            customerEmail: info.customer_email,
            specialistName: info.specialist_name,
            specialistEmail: info.specialist_email,
            serviceName: info.service_name,
            startTime: info.start_time
        }).catch(mailErr => console.error('Vendég lemondó e-mail hiba:', mailErr));

        res.json({
            message: 'Időpontodat sikeresen lemondtuk!',
            details: {
                specialistName: info.specialist_name,
                serviceName: info.service_name,
                startTime: info.start_time
            }
        });
    } catch (err) {
        console.error('Vendég lemondási hiba:', err);
        res.status(500).json({ message: 'Szerverhiba a lemondás során.' });
    }
});

router.get('/my-schedule', authenticateToken, async (req, res) => {
    try {
        let query = `
            SELECT b.id, b.customer_name, b.customer_phone, b.customer_email, b.start_time, b.end_time, b.status, b.notes,
                   s.name AS specialist_name, srv.name AS service_name, srv.price_text
            FROM bookings b
            JOIN specialists s ON b.specialist_id = s.id
            LEFT JOIN services srv ON b.service_id = srv.id
            WHERE b.status != 'cancelled'
        `;
        const params = [];

        if (req.user.role !== 'admin' && req.user.specialistId) {
            query += ` AND b.specialist_id = $1`;
            params.push(req.user.specialistId);
        }

        query += ` ORDER BY b.start_time ASC`;

        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (err) {
        console.error('Naptár lekérdezési hiba:', err);
        res.status(500).json({ message: 'Nem sikerült betölteni a foglalásokat.' });
    }
});

router.get('/shifts', authenticateToken, async (req, res) => {
    try {
        let query = `
            SELECT sh.id, sh.specialist_id, TO_CHAR(sh.work_date, 'YYYY-MM-DD') AS work_date, sh.start_hour, sh.end_hour, s.name AS specialist_name
            FROM specialist_shifts sh
            JOIN specialists s ON sh.specialist_id = s.id
            WHERE sh.work_date >= CURRENT_DATE
        `;
        const params = [];

        if (req.user.role !== 'admin' && req.user.specialistId) {
            query += ` AND sh.specialist_id = $1`;
            params.push(req.user.specialistId);
        }

        query += ` ORDER BY sh.work_date ASC, sh.start_hour ASC, s.name ASC`;

        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (err) {
        console.error('Műszakok lekérdezési hiba:', err);
        res.status(500).json({ message: 'Nem sikerült betölteni a megnyitott napokat.' });
    }
});

router.post('/shifts', authenticateToken, async (req, res) => {
    const { specialistId, workDate, startHour, endHour } = req.body;
    const targetSpecialistId = req.user.role === 'admin' ? specialistId : req.user.specialistId;

    if (!targetSpecialistId || !workDate) {
        return res.status(400).json({ message: 'Add meg a szakembert és a dátumot!' });
    }

    const startH = Number(startHour) || 8;
    const endH = Number(endHour) || 19;

    if (startH < 8 || endH > 19 || startH >= endH) {
        return res.status(400).json({ message: 'A nyitvatartás 08:00 és 19:00 között adható meg!' });
    }

    try {
        await pool.query(
            `INSERT INTO specialist_shifts (specialist_id, work_date, start_hour, end_hour)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (specialist_id, work_date, start_hour, end_hour) DO NOTHING`,
            [targetSpecialistId, workDate, startH, endH]
        );
        res.status(201).json({ message: 'Műszaksáv sikeresen rögzítve!' });
    } catch (err) {
        console.error('Műszak mentési hiba:', err);
        res.status(500).json({ message: 'Hiba a műszak mentésekor.' });
    }
});

router.delete('/shifts/:id', authenticateToken, async (req, res) => {
    try {
        await pool.query(`DELETE FROM specialist_shifts WHERE id = $1`, [req.params.id]);
        res.json({ message: 'Műszaksáv törölve!' });
    } catch (err) {
        console.error('Műszak törlési hiba:', err);
        res.status(500).json({ message: 'Hiba a műszak törlésekor.' });
    }
});

router.delete('/:id', authenticateToken, async (req, res) => {
    const bookingId = req.params.id;

    try {
        const bookingInfo = await pool.query(
            `SELECT b.customer_name, b.customer_email, b.start_time,
                    s.name AS specialist_name, srv.name AS service_name,
                    u.email AS specialist_email
             FROM bookings b
             JOIN specialists s ON b.specialist_id = s.id
             LEFT JOIN services srv ON b.service_id = srv.id
             LEFT JOIN users u ON u.specialist_id = s.id
             WHERE b.id = $1
             LIMIT 1`,
            [bookingId]
        );

        if (bookingInfo.rows.length === 0) {
            return res.status(404).json({ message: 'A foglalás nem található.' });
        }

        await pool.query(`UPDATE bookings SET status = 'cancelled' WHERE id = $1`, [bookingId]);

        const info = bookingInfo.rows[0];
        sendCancellationEmail({
            customerName: info.customer_name,
            customerEmail: info.customer_email,
            specialistName: info.specialist_name,
            specialistEmail: info.specialist_email,
            serviceName: info.service_name,
            startTime: info.start_time
        }).catch(mailErr => console.error('Lemondó e-mail hiba:', mailErr));

        res.json({ message: 'Foglalás sikeresen törölve!' });
    } catch (err) {
        console.error('Törlési hiba:', err);
        res.status(500).json({ message: 'Hiba a foglalás törlésekor.' });
    }
});

module.exports = router;
