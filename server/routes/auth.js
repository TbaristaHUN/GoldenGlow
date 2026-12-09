const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');

const router = express.Router();

router.post('/login', async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({ message: 'Add meg az e-mail címet és a jelszót!' });
    }

    try {
        const userResult = await pool.query(
            `SELECT u.id, u.email, u.password_hash, u.role, s.id AS specialist_id, s.name AS specialist_name, s.category 
             FROM users u 
             LEFT JOIN specialists s ON s.user_id = u.id 
             WHERE u.email = $1`,
            [email.toLowerCase().trim()]
        );

        if (userResult.rows.length === 0) {
            return res.status(401).json({ message: 'Hibás e-mail cím vagy jelszó.' });
        }

        const user = userResult.rows[0];


        const validPassword = await bcrypt.compare(password, user.password_hash);
        if (!validPassword) {
            return res.status(401).json({ message: 'Hibás e-mail cím vagy jelszó.' });
        }

   
        const tokenPayload = {
            id: user.id,
            email: user.email,
            role: user.role,
            specialistId: user.specialist_id,
            name: user.specialist_name || 'Admin'
        };

        const token = jwt.sign(tokenPayload, process.env.JWT_SECRET, { expiresIn: '24h' });

        res.json({
            message: 'Sikeres bejelentkezés!',
            token,
            user: tokenPayload
        });

    } catch (err) {
        console.error('Login hiba:', err);
        res.status(500).json({ message: 'Szerverhiba a bejelentkezés során.' });
    }
});

const authenticateToken = require('../middleware/auth');

router.post('/change-password', authenticateToken, async (req, res) => {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword || newPassword.length < 6) {
        return res.status(400).json({ message: 'Az új jelszónak legalább 6 karakter hosszúnak kell lennie!' });
    }

    try {
        const userRes = await pool.query('SELECT id, password_hash FROM users WHERE id = $1', [req.user.id]);
        if (userRes.rows.length === 0) {
            return res.status(404).json({ message: 'Felhasználó nem található.' });
        }

        const isMatch = await bcrypt.compare(currentPassword, userRes.rows[0].password_hash);
        if (!isMatch) {
            return res.status(401).json({ message: 'A jelenlegi jelszó hibás!' });
        }

        const salt = await bcrypt.genSalt(10);
        const newHash = await bcrypt.hash(newPassword, salt);

        await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [newHash, req.user.id]);

        res.json({ message: 'A jelszó sikeresen megváltozott!' });
    } catch (err) {
        console.error('Jelszóváltoztatási hiba:', err);
        res.status(500).json({ message: 'Szerverhiba a jelszó módosításakor.' });
    }
});

module.exports = router;